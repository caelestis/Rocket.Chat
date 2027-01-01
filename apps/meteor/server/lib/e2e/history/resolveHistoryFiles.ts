import { isE2EHistoryKeyId } from '@rocket.chat/core-typings';
import type { EncryptedContent, IMessage, ISubscription, IUpload } from '@rocket.chat/core-typings';
import { Messages, Subscriptions, Uploads } from '@rocket.chat/models';

import { historyFiles } from './toEncryptedMessage';
import { canAccessRoomIdAsync } from '../../authorization/canAccessRoom';
import { FileUpload } from '../../media/file-upload';
import { assertEncryptionIsAvailable } from '../encryptionCandidates';

export type HistoryFile = { sourceId: string; _id: string; rid: string; path: string; content: EncryptedContent };

export type HistoryFileResult = { files: HistoryFile[]; watchRoom?: string };

export type PreviousQuote = { messageId: string; nameHash: string; size: number };

const canReadSource = async (rid: string, userId: string): Promise<boolean> => {
	const member = await Subscriptions.findOneByRoomIdAndUserId<Pick<ISubscription, '_id'>>(rid, userId, { projection: { _id: 1 } });
	return Boolean(member) && canAccessRoomIdAsync(rid, userId);
};

/** Copies from before the id mapping can only be identified inside the original message. Reject ambiguous matches. */
const resolvePreviousQuote = async (
	userId: string,
	sourceId: string,
	{ messageId, nameHash, size }: PreviousQuote,
): Promise<HistoryFile[]> => {
	const message = await Messages.findOneById<Pick<IMessage, 'rid' | 't' | '_hidden' | 'file' | 'files'>>(messageId, {
		projection: { rid: 1, t: 1, _hidden: 1, file: 1, files: 1 },
	});
	if (message?.t !== 'e2e' || message._hidden || !(await canReadSource(message.rid, userId))) {
		return [];
	}
	const matches = historyFiles(message).filter((file) => file.name === nameHash && file.size === size);
	if (matches.length !== 1) {
		return [];
	}
	const copy = await Uploads.findOneById(matches[0]._id);
	if (
		!copy ||
		copy.rid !== message.rid ||
		copy.name !== nameHash ||
		copy.size !== size ||
		copy.historySourceId ||
		copy.replacesFileIds ||
		copy._hidden ||
		copy.expiresAt ||
		copy.content?.algorithm !== 'rc.v2.aes-sha2' ||
		!isE2EHistoryKeyId(copy.content.kid)
	) {
		return [];
	}
	return [{ sourceId, _id: copy._id, rid: message.rid, path: FileUpload.getPath(`${copy._id}/${copy.name}`), content: copy.content }];
};

/** A forward may be in a different room. Access and the encrypted metadata always belong to the source room. */
export const resolveHistoryFiles = async (userId: string, fileIds: string[], previous?: PreviousQuote): Promise<HistoryFileResult> => {
	assertEncryptionIsAvailable('resolveHistoryFiles');
	const files: HistoryFile[] = [];
	const allowed = new Map<string, boolean>();
	for await (const { _id, rid, name, content, historySourceId } of Uploads.findHistoryCopiesBySourceIds(fileIds)) {
		if (!rid || !historySourceId || !name || content?.algorithm !== 'rc.v2.aes-sha2' || !isE2EHistoryKeyId(content.kid)) {
			continue;
		}
		if (!allowed.has(rid)) {
			allowed.set(rid, await canReadSource(rid, userId));
		}
		if (allowed.get(rid)) {
			files.push({ sourceId: historySourceId, _id, rid, content, path: FileUpload.getPath(`${_id}/${name}`) });
		}
	}
	if (files.length || fileIds.length !== 1) {
		return { files };
	}

	// A forward may already be open when its source is encrypted. Only a member can watch that room for completion.
	const original = await Uploads.findOneById<Pick<IUpload, 'rid' | '_hidden' | 'expiresAt' | 'content'>>(fileIds[0], {
		projection: { 'rid': 1, '_hidden': 1, 'expiresAt': 1, 'content.algorithm': 1 },
	});
	if (original) {
		if (original.rid && !original._hidden && !original.expiresAt && !original.content && (await canReadSource(original.rid, userId))) {
			return { files, watchRoom: original.rid };
		}
		return { files };
	}
	return { files: previous ? await resolvePreviousQuote(userId, fileIds[0], previous) : files };
};
