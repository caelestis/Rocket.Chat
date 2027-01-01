import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { Writable } from 'node:stream';

import type { FileProp, IMessage, IUpload, MessageAttachment } from '@rocket.chat/core-typings';
import { isE2EEUpload } from '@rocket.chat/core-typings';
import { Messages, Uploads } from '@rocket.chat/models';

import { createFileCipher, encryptContent } from './historyKey';
import type { HistoryKey } from './historyKey';
import { pipeStoredFile, tap } from './storedFile';
import { fileIdOf, historyFiles, linkedFileId } from './toEncryptedMessage';
import type { ReencryptedFile } from './toEncryptedMessage';
import { UploadFS } from '../../../ufs';
import { FileUpload } from '../../media/file-upload';

const hashedName = (name: string): string => createHash('sha256').update(name).digest('hex');

type SealedFile = Pick<ReencryptedFile, 'encryption' | 'sha256'> & {
	size: number;
	/** Of the ciphertext, to tell later whether the store kept it whole. */
	sealedSha256: string;
};

/**
 * Writes the ciphertext of a stored file to `path`. It fails unless the store handed over as many
 * bytes as the file was uploaded with: what replaces a file for good must be made from all of it.
 */
const sealStoredFile = async (upload: IUpload, path: string): Promise<SealedFile> => {
	const cipher = await createFileCipher();
	const plain = createHash('sha256');
	const sealed = createHash('sha256');

	const size = await pipeStoredFile(upload, [
		tap((chunk) => plain.update(chunk)),
		cipher.stream,
		tap((chunk) => sealed.update(chunk)),
		createWriteStream(path),
	]);

	if (size !== upload.size) {
		throw new Error(`The file store handed over ${size} bytes of file ${upload._id}, which was uploaded with ${upload.size}`);
	}

	return { size, sha256: plain.digest('hex'), sealedSha256: sealed.digest('hex'), encryption: cipher.encryption };
};

/** Whether the store gives back, byte for byte, what it was given to keep as the encrypted copy. */
const isKeptWhole = async (copy: IUpload, { size, sealedSha256 }: SealedFile): Promise<boolean> => {
	const kept = createHash('sha256');

	const keptSize = await pipeStoredFile(copy, [
		new Writable({
			write(chunk: Buffer, _encoding, done) {
				kept.update(chunk);
				done();
			},
		}),
	]).catch(() => -1);

	return keptSize === size && kept.digest('hex') === sealedSha256;
};

export const discardEncryptedCopy = (copyId: IUpload['_id']): Promise<unknown> => FileUpload.getStore('Uploads').deleteById(copyId);

/**
 * Stores a file kept in the clear again as ciphertext, under a new id, described only by encrypted
 * metadata, exactly like a file a client encrypts before uploading. The copy remembers what it
 * replaces until that is gone, so an interrupted run can be finished later. It fails, leaving
 * nothing behind, unless the store proved to hold the copy whole: the original is removed on its word.
 */
const storeEncryptedCopy = async (upload: IUpload, thumbnailIds: IUpload['_id'][], historyKey: HistoryKey): Promise<ReencryptedFile> => {
	const name = upload.name ?? '';
	const type = upload.type ?? 'application/octet-stream';
	const ciphertextPath = UploadFS.getTempFilePath(`history-${randomUUID()}`);

	try {
		const sealed = await sealStoredFile(upload, ciphertextPath);
		const { size, sha256, encryption } = sealed;

		// Not `insert`: the upload rules judged this file when it arrived, and its uploader may have left the room since.
		const copy = await FileUpload.getStore('Uploads')._doInsert(
			{
				name: hashedName(name),
				size,
				type: 'application/octet-stream',
				typeGroup: 'application',
				rid: upload.rid,
				userId: upload.userId,
				content: await encryptContent(historyKey, { type, typeGroup: type.split('/')[0], name, encryption, hashes: { sha256 } }),
				replacesFileIds: [upload._id, ...thumbnailIds],
				...(upload._hidden && { _hidden: true }),
			},
			ciphertextPath,
		);

		if (!(await isKeptWhole(copy, sealed))) {
			await discardEncryptedCopy(copy._id);
			throw new Error(`The file store did not keep the encrypted copy of file ${upload._id} whole`);
		}

		if (upload.uploadedAt) {
			await Uploads.setUploadedAtById(copy._id, upload.uploadedAt);
		}

		return {
			replaces: upload._id,
			stored: {
				_id: copy._id,
				name: copy.name ?? '',
				type: copy.type ?? 'application/octet-stream',
				size: copy.size ?? size,
				format: '',
				typeGroup: 'application',
			},
			path: FileUpload.getPath(`${copy._id}/${copy.name}`),
			original: { name, type, size, format: upload.identify?.format ?? '' },
			encryption,
			sha256,
		};
	} finally {
		await rm(ciphertextPath, { force: true });
	}
};

/**
 * Removes what an encrypted copy took the place of: the file stored in the clear and the thumbnails
 * made from it. A file some message still points at stays until that message is encrypted too.
 * What is left of a deleted message does not count: it only forgets the files.
 */
export const removeReplacedFiles = async (copyId: IUpload['_id'], ensureActive: () => Promise<void>): Promise<void> => {
	const copy = await Uploads.findOneById<Pick<IUpload, '_id' | 'replacesFileIds'>>(copyId, { projection: { replacesFileIds: 1 } });
	if (!copy?.replacesFileIds) {
		return;
	}

	await ensureActive();
	await Messages.unsetFilesOfRemovedByFileIds(copy.replacesFileIds);

	const store = FileUpload.getStore('Uploads');
	let stillInUse = false;

	for (const id of copy.replacesFileIds) {
		if (await Messages.getMessageByFileId(id)) {
			stillInUse = true;
			continue;
		}

		await ensureActive();
		await store.deleteById(id);
	}

	if (!stillInUse) {
		await Uploads.unsetReplacesFileIdsById(copyId);
	}
};

/**
 * Finishes what a run that died left half done in a room: a copy some message already points at
 * only waits for its original to be removed; a copy no message uses is itself the leftover.
 */
export const finishInterruptedFileReplacements = async (rid: IMessage['rid'], ensureActive: () => Promise<void>): Promise<void> => {
	const copies = await Uploads.findReplacingAFileByRoomId<Pick<IUpload, '_id'>>(rid, { projection: { _id: 1 } }).toArray();

	for (const { _id } of copies) {
		if (await Messages.getMessageByFileId(_id)) {
			await removeReplacedFiles(_id, ensureActive);
			continue;
		}

		await ensureActive();
		await discardEncryptedCopy(_id);
	}
};

export type MessageFilesOutcome = {
	reencrypted: ReencryptedFile[];
	/** Copies made for this message, as opposed to ones an earlier message of the room already made. */
	created: ReencryptedFile[];
	/** Thumbnails that go away with their originals. */
	removedFileIds: FileProp['_id'][];
	/** Files that stay as they were because they are not this room's to encrypt: gone, or belonging to another room. */
	skipped: number;
};

/**
 * Tells which of the files listed on a message are thumbnails, and of which file when that is
 * known. Messages said it in three ways over the years: in the list itself, in the record of the
 * thumbnail, and before either only in the attachment, which shows one file as the preview of another.
 */
const thumbnailsAmong = (
	files: FileProp[],
	uploads: Map<IUpload['_id'], IUpload>,
	attachments: MessageAttachment[],
): Map<FileProp['_id'], FileProp['_id'] | undefined> => {
	const listed = new Set(files.map(({ _id }) => _id));
	const originals = new Map<FileProp['_id'], FileProp['_id'] | undefined>();

	for (const { _id, typeGroup } of files) {
		const upload = uploads.get(_id);
		if (typeGroup === 'thumb' || upload?.typeGroup === 'thumb' || upload?.originalFileId) {
			originals.set(_id, upload?.originalFileId);
		}
	}

	for (const attachment of attachments) {
		const preview = linkedFileId((attachment as { image_url?: string }).image_url);
		const shown = fileIdOf(attachment);
		if (preview && shown && preview !== shown && listed.has(preview) && listed.has(shown)) {
			originals.set(preview, originals.get(preview) ?? shown);
		}
	}

	return originals;
};

/**
 * Stores again, encrypted, every file of a message that the room still holds in the clear.
 * `known` carries the copies across the messages of one room, because an edited message and
 * its kept history point at the same file. It fails when a file that should be encrypted could
 * not be: the message then has to stay as it is, to be tried again.
 */
export const reencryptMessageFiles = async (
	message: Pick<IMessage, 'rid' | 'file' | 'files' | 'attachments'>,
	historyKey: HistoryKey,
	known: Map<IUpload['_id'], ReencryptedFile>,
): Promise<MessageFilesOutcome> => {
	const files = historyFiles(message);
	const outcome: MessageFilesOutcome = { reencrypted: [], created: [], removedFileIds: [], skipped: 0 };
	if (files.length === 0) {
		return outcome;
	}

	const uploads = new Map((await Uploads.findByIds(files.map(({ _id }) => _id)).toArray()).map((upload) => [upload._id, upload]));
	const originalOf = thumbnailsAmong(files, uploads, message.attachments ?? []);
	const onlyFile = files.length - originalOf.size === 1;
	// A thumbnail that does not name its original, as old ones do not, belongs to the only file of the message.
	const thumbnailsOf = (originalId: FileProp['_id']): FileProp['_id'][] =>
		[...originalOf].filter(([, original]) => original === originalId || (onlyFile && !original)).map(([thumbnailId]) => thumbnailId);

	for (const { _id } of files) {
		if (originalOf.has(_id)) {
			continue;
		}

		const earlier = known.get(_id);
		if (earlier) {
			outcome.reencrypted.push(earlier);
			outcome.removedFileIds.push(...thumbnailsOf(_id));
			continue;
		}

		const upload = uploads.get(_id);
		if (upload && isE2EEUpload(upload)) {
			continue;
		}
		if (!upload || upload.rid !== message.rid) {
			outcome.skipped++;
			continue;
		}

		const copy = await storeEncryptedCopy(upload, thumbnailsOf(_id), historyKey);
		known.set(_id, copy);
		outcome.reencrypted.push(copy);
		outcome.created.push(copy);
		outcome.removedFileIds.push(...thumbnailsOf(_id));
	}

	return outcome;
};
