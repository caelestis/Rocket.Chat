import type { EncryptedContent, FileProp, IMessage, MessageAttachment } from '@rocket.chat/core-typings';

import { getFileExtension } from '../../../../lib/utils/getFileExtension';

type Encrypt = (payload: Record<string, unknown>) => Promise<EncryptedContent>;

/** A file of the message that now exists as ciphertext under a new id. */
export type ReencryptedFile = {
	replaces: FileProp['_id'];
	/** How the message refers to the encrypted copy where everyone can read it: nothing of the original shows. */
	stored: FileProp;
	path: string;
	original: Pick<FileProp, 'name' | 'type' | 'size' | 'format'>;
	encryption: { key: JsonWebKey; iv: string };
	sha256: string;
};

export type EncryptedMessageChange = {
	content: EncryptedContent;
	/** What replaces the readable attachments. Absent when none may stay. */
	attachments?: MessageAttachment[];
	/** What replaces the readable file list. Absent when no file was stored again, and the list stays as it is. */
	files?: FileProp[];
};

/**
 * Whether a message stored in the clear can become an encrypted one. Interactive messages cannot:
 * their blocks live outside the encrypted content, so encrypting the text would hide nothing.
 */
export const isEncryptableHistoryMessage = (message: IMessage): boolean =>
	!message.blocks?.length && Boolean(message.msg || message.attachments?.length || message.files?.length || message.file?._id);

export const historyFiles = ({ files, file }: Pick<IMessage, 'files' | 'file'>): FileProp[] => {
	if (files?.length) {
		return files;
	}
	return file?._id ? [file] : [];
};

/** The id of the file of this workspace that a link leads to. */
export const linkedFileId = (link: string | undefined): string | undefined => link?.match(/\/file-upload\/([^/]+)\//)?.[1];

/** The id of the file an attachment shows. */
export const fileIdOf = (attachment: MessageAttachment): string | undefined => {
	const { fileId, title_link: link } = attachment as { fileId?: string; title_link?: string };

	return fileId ?? linkedFileId(link);
};

/** The link of the quoted message, when the text names it: clients build a quote of their own from such a link. */
const quoteLinkInText = (attachment: MessageAttachment, msg: string): string | undefined => {
	const { message_link: link } = attachment as { message_link?: string };

	return link && msg.includes(link) ? link : undefined;
};

/** The text without the link nobody sees that clients put in front of a quote. A link the author wrote out stays. */
const withoutHiddenLink = (msg: string, link: string): string => {
	const hidden = `[ ](${link})`;
	const at = msg.indexOf(hidden);
	if (at === -1) {
		return msg;
	}

	const after = at + hidden.length;

	return msg.slice(0, at) + msg.slice(/\s/.test(msg.charAt(after)) ? after + 1 : after);
};

const pointAtEncryptedCopy = (attachment: MessageAttachment, file: ReencryptedFile): MessageAttachment => {
	const { descriptionMd: _derived, ...kept } = attachment;

	return {
		...kept,
		title_link: file.path,
		...('image_url' in attachment && { image_url: file.path, image_type: file.original.type, image_size: file.original.size }),
		...('audio_url' in attachment && { audio_url: file.path }),
		...('video_url' in attachment && { video_url: file.path }),
		encryption: file.encryption,
		hashes: { sha256: file.sha256 },
		fileId: file.stored._id,
	};
};

/** How a message shows a file that none of its attachments showed, so that the message still leads to the file. */
const attachmentFor = ({ stored, path, original, encryption, sha256 }: ReencryptedFile): MessageAttachment => ({
	title: original.name,
	title_link: path,
	title_link_download: true,
	type: 'file',
	format: getFileExtension(original.name),
	size: original.size,
	fileId: stored._id,
	encryption,
	hashes: { sha256 },
});

/** What the server shows of an encrypted file to those without the key, as it does for files clients encrypt. */
const placeholderFor = ({ stored, path }: ReencryptedFile): MessageAttachment => ({
	title: stored.name,
	title_link: path,
	title_link_download: true,
	type: 'file',
	format: getFileExtension(stored.name),
	size: stored.size,
	fileId: stored._id,
});

export const repairedHistoryFiles = (message: IMessage, reencrypted: ReencryptedFile[], removedFileIds: string[]) => {
	const copies = new Map(reencrypted.map((file) => [file.replaces, file.stored]));
	return {
		files: historyFiles(message)
			.filter(({ _id }) => !removedFileIds.includes(_id))
			.map((file) => copies.get(file._id) ?? file),
		attachments: reencrypted.map((file) => ({ ...placeholderFor(file), historySourceId: file.replaces })),
	};
};

/**
 * The encrypted form of a message stored in the clear, laid out as a client would have sent it,
 * so every client reads it back without knowing the server wrote it.
 *
 * A quote is a copy of the quoted text. It is dropped only where `rebuiltByReaders` says the
 * readers' clients make it again from the link in the text; anywhere else it is all that is left
 * of the quoted message for them, and it stays.
 */
export const toEncryptedMessage = async (
	message: IMessage,
	{
		reencrypted,
		removedFileIds,
		encrypt,
		rebuiltByReaders = () => false,
	}: {
		reencrypted: ReencryptedFile[];
		removedFileIds: FileProp['_id'][];
		encrypt: Encrypt;
		rebuiltByReaders?: (quoteLink: string) => boolean;
	},
): Promise<EncryptedMessageChange> => {
	let msg = message.msg ?? '';
	const byReplacedId = new Map(reencrypted.map((file) => [file.replaces, file]));
	const shown = new Set<ReencryptedFile>();
	const attachments: MessageAttachment[] = [];

	for (const attachment of message.attachments ?? []) {
		const quoteLink = quoteLinkInText(attachment, msg);
		if (quoteLink && rebuiltByReaders(quoteLink)) {
			continue;
		}
		if (quoteLink) {
			msg = withoutHiddenLink(msg, quoteLink);
		}

		const file = byReplacedId.get(fileIdOf(attachment) ?? '');
		if (file) {
			shown.add(file);
		}
		attachments.push(file ? pointAtEncryptedCopy(attachment, file) : attachment);
	}

	attachments.push(...reencrypted.filter((file) => !shown.has(file)).map(attachmentFor));

	if (reencrypted.length === 0) {
		return { content: await encrypt({ msg, ...(attachments.length > 0 && { attachments }) }) };
	}

	const listed = historyFiles(message);
	const remaining = listed.filter(({ _id }) => !removedFileIds.includes(_id));

	const readableByMembers = remaining.map((file) => {
		const moved = byReplacedId.get(file._id);
		return moved ? { _id: moved.stored._id, ...moved.original } : file;
	});

	return {
		content: await encrypt({
			msg,
			...(attachments.length > 0 && { attachments }),
			files: readableByMembers,
			file: readableByMembers[0],
		}),
		attachments: reencrypted.map(placeholderFor),
		files: remaining.map((file) => byReplacedId.get(file._id)?.stored ?? file),
	};
};

/**
 * The attachments of a "message pinned" notice with its copy of the pinned text encrypted,
 * or `undefined` when the notice holds no copy. Nested attachments are dropped: they point at
 * files that stop existing, and the pinned message itself keeps them.
 */
export const toEncryptedPinNotice = async (notice: IMessage, encrypt: Encrypt): Promise<MessageAttachment[] | undefined> => {
	const [pinned, ...rest] = notice.attachments ?? [];
	if (!pinned) {
		return undefined;
	}

	const { text } = pinned as { text?: string };

	return [{ ...pinned, text: '', attachments: [], content: await encrypt({ msg: text ?? '' }) }, ...rest];
};
