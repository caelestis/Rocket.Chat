import type { IE2EHistoryEncryption } from '@rocket.chat/core-typings';
import type { Document, FindCursor, FindOptions, UpdateResult } from 'mongodb';

import type { IBaseModel } from './IBaseModel';

type Progress = Partial<Pick<IE2EHistoryEncryption, 'status' | 'total' | 'encrypted' | 'encryptedFiles' | 'skippedFiles' | 'recipients'>>;

export interface IE2EHistoryEncryptionsModel extends IBaseModel<IE2EHistoryEncryption> {
	/**
	 * Takes the room for a new run and tells whether it got it. It does not while another run is
	 * queued or running there, unless that run gave no sign of life since `deadBefore`.
	 */
	startByRoomId(run: Omit<IE2EHistoryEncryption, '_updatedAt'>, deadBefore: Date): Promise<boolean>;
	setProgressByRoomId(rid: IE2EHistoryEncryption['_id'], progress: Progress, runId: string): Promise<UpdateResult>;
	finishByRoomId(rid: IE2EHistoryEncryption['_id'], status: 'done' | 'failed', runId: string, error?: string): Promise<UpdateResult>;
	keepAliveByRoomIds(runs: Pick<IE2EHistoryEncryption, '_id' | 'runId'>[]): Promise<Document | UpdateResult>;
	findByRoomIds(rids: IE2EHistoryEncryption['_id'][], options?: FindOptions<IE2EHistoryEncryption>): FindCursor<IE2EHistoryEncryption>;
}
