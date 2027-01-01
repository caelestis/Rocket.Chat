import { api } from '@rocket.chat/core-services';
import type { IMessage, IRoom, ISubscription, IUser } from '@rocket.chat/core-typings';
import { isQuoteAttachment } from '@rocket.chat/core-typings';
import { E2EHistoryEncryptions, Messages, Rooms, Subscriptions, Users } from '@rocket.chat/models';

import { encryptContent, generateHistoryKey, wrapHistoryKeyFor } from './historyKey';
import type { HistoryKey } from './historyKey';
import {
	discardEncryptedCopy,
	finishInterruptedFileReplacements,
	reencryptMessageFiles,
	removeReplacedFiles,
} from './reencryptMessageFiles';
import type { MessageFilesOutcome } from './reencryptMessageFiles';
import { SIGN_OF_LIFE_INTERVAL_MS } from './runLiveness';
import {
	historyFiles,
	isEncryptableHistoryMessage,
	repairedHistoryFiles,
	toEncryptedMessage,
	toEncryptedPinNotice,
} from './toEncryptedMessage';
import type { ReencryptedFile } from './toEncryptedMessage';
import { settings } from '../../../settings';
import { SystemLogger } from '../../logger/system';
import { notifyOnRoomChangedById, notifyOnSubscriptionChanged } from '../../notifyListener';

const MESSAGES_PER_READ = 100;

const MEMBERS_PER_READ = 500;

/** A message someone changes while it is being encrypted is left for another go over the room; this many at most. */
const MOST_PASSES = 3;

type Progress = { encrypted: number; encryptedFiles: number; skippedFiles: number };

class RunReplacedError extends Error {}

type UpdateProgress = (progress: Parameters<typeof E2EHistoryEncryptions.setProgressByRoomId>[1]) => Promise<void>;

type Run = {
	updateProgress: UpdateProgress;
	ensureActive: () => Promise<void>;
	checkAfterPause: () => Promise<void> | undefined;
	deferred: boolean;
	rid: IRoom['_id'];
	historyKey: HistoryKey;
	encryptFiles: boolean;
	/** The encrypted copies made so far, by the id of the file each replaces. */
	copies: Map<string, ReencryptedFile>;
	progress: Progress;
	/** Why the last message that had to stay in the clear did. */
	lastFailure?: string;
};

const NO_FILES: MessageFilesOutcome = { reencrypted: [], created: [], removedFileIds: [], skipped: 0 };

/**
 * Hands the key to every member who owns a key pair, as one more old key of the room, and tells
 * how many received it. Their clients then read the history with no change on their side.
 */
const distributeHistoryKey = async (
	rid: IRoom['_id'],
	historyKey: HistoryKey,
	checkAfterPause: Run['checkAfterPause'],
): Promise<number> => {
	const members = await Subscriptions.findByRoomId<Pick<ISubscription, '_id' | 'u'>>(rid, { projection: { 'u._id': 1 } }).toArray();
	const memberIds = members.map(({ u }) => u._id);

	let recipients = 0;

	for (let read = 0; read < memberIds.length; read += MEMBERS_PER_READ) {
		const keyOwners = Users.findByIdsWithPublicE2EKey<Pick<IUser, '_id' | 'active' | 'e2e'>>(
			memberIds.slice(read, read + MEMBERS_PER_READ),
			{
				projection: { 'active': 1, 'e2e.public_key': 1 },
			},
		);

		for await (const { _id, active, e2e } of keyOwners) {
			if (!active) {
				continue;
			}
			const wrapped = await wrapHistoryKeyFor(historyKey, e2e?.public_key ?? '').catch(() => undefined);
			if (!wrapped) {
				continue;
			}

			await checkAfterPause();
			const subscription = await Subscriptions.addOldRoomKeyByRoomIdAndUserId(rid, _id, {
				e2eKeyId: historyKey.kid,
				ts: new Date(),
				E2EKey: wrapped,
			});
			if (!subscription) {
				continue;
			}

			void notifyOnSubscriptionChanged(subscription);
			recipients++;
		}
	}

	return recipients;
};

const encryptPinNotice = async (notice: IMessage, { historyKey, checkAfterPause }: Run): Promise<boolean> => {
	const attachments = await toEncryptedPinNotice(notice, (payload) => encryptContent(historyKey, payload));
	if (!attachments) {
		return false;
	}

	await checkAfterPause();
	const { modifiedCount } = await Messages.setEncryptedPinNoticeById(notice._id, notice._updatedAt, attachments);

	return modifiedCount > 0;
};

const quotedMessageId = (link: string): IMessage['_id'] | undefined => {
	try {
		const ids = new URL(link).searchParams.getAll('msg');
		return ids.length === 1 ? ids[0] || undefined : undefined;
	} catch {
		return undefined;
	}
};

/**
 * The quotes of a message that the clients of its readers build again from the link in the text.
 * They can for a readable message of the same room, addressed as this workspace is today. A quote
 * of anything else, such as a message forwarded from another room, is all its readers have of it.
 */
const quotesRebuiltByReaders = async ({ rid, msg, attachments }: IMessage): Promise<Set<string>> => {
	const siteUrl = settings.get<string>('Site_Url');
	const rebuilt = new Set<string>();

	for (const attachment of attachments ?? []) {
		const link = isQuoteAttachment(attachment) ? attachment.message_link : undefined;
		const quotedId = link && msg?.includes(link) && (!siteUrl || link.includes(siteUrl)) ? quotedMessageId(link) : undefined;
		if (!link || !quotedId) {
			continue;
		}

		const quoted = await Messages.findOneById<Pick<IMessage, '_id' | 'rid' | 't'>>(quotedId, { projection: { rid: 1, t: 1 } });
		if (quoted?.rid === rid && (!quoted.t || quoted.t === 'e2e')) {
			rebuilt.add(link);
		}
	}

	return rebuilt;
};

/** Tells whether the message was encrypted. It is not when someone changed it since it was read. */
const encryptMessage = async (message: IMessage, run: Run): Promise<boolean> => {
	if (message.t === 'message_pinned') {
		return encryptPinNotice(message, run);
	}

	if (!isEncryptableHistoryMessage(message)) {
		return false;
	}

	if (!run.encryptFiles && historyFiles(message).length) {
		run.deferred = true;
		return false;
	}

	const files = run.encryptFiles ? await reencryptMessageFiles(message, run.historyKey, run.copies) : NO_FILES;
	let modifiedCount: number;
	if (message.t === 'e2e') {
		// The server no longer has the key to this text. Only the file references outside it may change.
		const repaired = repairedHistoryFiles(message, files.reencrypted, files.removedFileIds);
		await run.ensureActive();
		({ modifiedCount } = await Messages.setEncryptedHistoryFilesById(
			message._id,
			message._updatedAt,
			repaired.files,
			repaired.attachments,
		));
	} else {
		const rebuilt = await quotesRebuiltByReaders(message);
		const change = await toEncryptedMessage(message, {
			reencrypted: files.reencrypted,
			removedFileIds: files.removedFileIds,
			encrypt: (payload) => encryptContent(run.historyKey, payload),
			rebuiltByReaders: (quoteLink) => rebuilt.has(quoteLink),
		});

		if (files.reencrypted.length) {
			await run.ensureActive();
		} else {
			await run.checkAfterPause();
		}
		({ modifiedCount } = await Messages.setEncryptedHistoryContentById(message._id, message._updatedAt, change));
	}

	if (modifiedCount === 0) {
		for (const copy of files.created) {
			run.copies.delete(copy.replaces);
			await run.ensureActive();
			await discardEncryptedCopy(copy.stored._id);
		}
		return false;
	}

	for (const copy of files.reencrypted) {
		await removeReplacedFiles(copy.stored._id, run.ensureActive);
	}

	run.progress.encryptedFiles += files.created.length;
	run.progress.skippedFiles += files.skipped;

	return true;
};

/** Where a reading of the room stopped: the time of the last message read, and the messages of that time already read. */
type ReadUpTo = { ts: IMessage['ts']; excludedIds: IMessage['_id'][] };

const readUpTo = (messages: IMessage[], previous: ReadUpTo | undefined): ReadUpTo => {
	const { ts } = messages[messages.length - 1];
	const sameTime = messages.filter((message) => message.ts.getTime() === ts.getTime()).map(({ _id }) => _id);

	return { ts, excludedIds: previous?.ts.getTime() === ts.getTime() ? [...previous.excludedIds, ...sameTime] : sameTime };
};

/** Goes once over what the room stores in the clear, oldest first. */
const encryptOnce = async (run: Run): Promise<void> => {
	let last: ReadUpTo | undefined;

	for (;;) {
		const messages = await Messages.findPlaintextHistoryByRoomId(run.rid, last, {
			sort: { ts: 1 },
			limit: MESSAGES_PER_READ,
		}).toArray();
		if (messages.length === 0) {
			break;
		}

		for (const message of messages) {
			try {
				if (await encryptMessage(message, run)) {
					run.progress.encrypted++;
				}
			} catch (err) {
				if (err instanceof RunReplacedError) {
					throw err;
				}
				run.lastFailure = `message ${message._id}: ${err instanceof Error ? err.message : String(err)}`;
				SystemLogger.error({ msg: 'Could not encrypt a message of the history of a room', rid: run.rid, messageId: message._id, err });
			}
		}

		last = readUpTo(messages, last);
		await run.updateProgress(run.progress);
	}
};

/** The room list shows the last message of each room; it must not keep showing one that is now encrypted. */
const refreshLastMessage = async (rid: IRoom['_id'], ensureActive: Run['ensureActive']): Promise<void> => {
	const last = settings.get<boolean>('Store_Last_Message') ? await Messages.getLastVisibleUserMessageSentByRoomId(rid) : null;
	await ensureActive();
	await Rooms.resetLastMessageById(rid, last);
	void notifyOnRoomChangedById(rid);
};

/** A client that shows the room holds its messages as they were, with links to files that are gone; it has to load the room again. */
const reloadRoomInClients = (rid: IRoom['_id']): void => {
	void api.broadcast('notify.importedMessages', { roomIds: [rid] });
};

/**
 * Encrypts what an encrypted room still stores in the clear: the messages from before it was
 * encrypted and their files. It makes a key of its own for that, gives it to the members before
 * it touches a message, and forgets it when done. A run that died is safe to start again.
 */
export const encryptRoomHistory = async (rid: IRoom['_id'], runId: string): Promise<void> => {
	let checkedAt = 0;
	const updateProgress: UpdateProgress = async (progress) => {
		const sentAt = Date.now();
		const { matchedCount } = await E2EHistoryEncryptions.setProgressByRoomId(rid, progress, runId);
		if (!matchedCount) {
			throw new RunReplacedError('This history encryption run is no longer active');
		}
		checkedAt = sentAt;
	};
	const ensureActive = () => updateProgress({});
	// A paused worker can wake up mid-batch. Avoid a job write per message while the last check is still fresh.
	const checkAfterPause = () => (Date.now() - checkedAt >= SIGN_OF_LIFE_INTERVAL_MS ? ensureActive() : undefined);

	const room = await Rooms.findOneById<Pick<IRoom, '_id' | 'encrypted'>>(rid, { projection: { encrypted: 1 } });
	if (!room?.encrypted) {
		throw new Error('The room is not encrypted');
	}

	const total = await Messages.countPlaintextHistoryByRoomId(rid);
	await updateProgress({ status: 'running', total });
	await Messages.clearRemovedHistoryByRoomId(rid);
	await finishInterruptedFileReplacements(rid, ensureActive);

	const encryptFiles = settings.get<boolean>('E2E_Enable_Encrypt_Files');
	const pending = !encryptFiles && total > 0 ? await Messages.countHistoryFilesByRoomIds([rid]) : { files: 0, messages: 0 };
	let left = total;
	let deferred = pending.messages > 0;
	let lastFailure: string | undefined;

	if (deferred) {
		await updateProgress({ skippedFiles: pending.files });
	}
	if (total > pending.messages) {
		const historyKey = await generateHistoryKey();

		const recipients = await distributeHistoryKey(rid, historyKey, checkAfterPause);
		if (recipients === 0) {
			throw new Error('No member of the room could receive the key to its history');
		}
		await updateProgress({ recipients });

		const run: Run = {
			updateProgress,
			ensureActive,
			checkAfterPause,
			deferred: false,
			rid,
			historyKey,
			encryptFiles,
			copies: new Map(),
			progress: { encrypted: 0, encryptedFiles: 0, skippedFiles: pending.files },
		};

		for (let pass = 0; left > 0 && pass < MOST_PASSES; pass++) {
			await encryptOnce(run);
			left = await Messages.countPlaintextHistoryByRoomId(rid);
			if (run.deferred) {
				deferred = true;
				break;
			}
		}

		await finishInterruptedFileReplacements(rid, ensureActive);
		({ lastFailure } = run);
	}

	// Also when nothing was left: a run that died may have encrypted everything without getting this far.
	await refreshLastMessage(rid, ensureActive);
	reloadRoomInClients(rid);

	if (left > 0 && deferred) {
		throw new Error('error-e2e-history-files-disabled');
	}
	if (left > 0) {
		throw new Error(`${left} message(s) could not be encrypted${lastFailure ? `; the last one to fail was ${lastFailure}` : ''}`);
	}

	await E2EHistoryEncryptions.finishByRoomId(rid, 'done', runId);
};
