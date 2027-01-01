import type { IRocketChatRecord } from './IRocketChatRecord';
import type { IRoom } from './IRoom';
import type { IUser } from './IUser';

/**
 * The last time the server encrypted the messages a room stored in the clear.
 * One record per room, with the room id as its own.
 */
export interface IE2EHistoryEncryption extends IRocketChatRecord {
	_id: IRoom['_id'];
	/** A retry replaces a previous worker's claim on the same room. */
	runId: string;
	status: 'queued' | 'running' | 'done' | 'failed';
	startedAt: Date;
	startedBy: Pick<IUser, '_id' | 'username'>;
	/** Refreshed while the run is alive, so a run that died with its server can be told apart. */
	aliveAt: Date;
	finishedAt?: Date;
	/** Messages found in the clear when the run started. */
	total: number;
	encrypted: number;
	encryptedFiles: number;
	/** Files left as they were because their record is gone or belongs to another room. */
	skippedFiles: number;
	/** Members who received the key this run encrypted with. */
	recipients: number;
	error?: string;
}

const HISTORY_KEY_ID_PREFIX = 'history-';

/** Names a key the server makes to encrypt the history of a room. */
export const toE2EHistoryKeyId = (unique: string): string => `${HISTORY_KEY_ID_PREFIX}${unique}`;

/** Whether the key was made by the server to encrypt history, and not by a member as a room key. */
export const isE2EHistoryKeyId = (keyId: string | undefined): boolean => keyId?.startsWith(HISTORY_KEY_ID_PREFIX) ?? false;
