import type { IE2EHistoryEncryption, RocketChatRecordDeleted } from '@rocket.chat/core-typings';
import type { IE2EHistoryEncryptionsModel } from '@rocket.chat/model-typings';
import type { Collection, Db, Document, FindCursor, FindOptions, UpdateResult } from 'mongodb';

import { BaseRaw } from './BaseRaw';

type Progress = Partial<Pick<IE2EHistoryEncryption, 'status' | 'total' | 'encrypted' | 'encryptedFiles' | 'skippedFiles' | 'recipients'>>;

const DUPLICATE_KEY = 11000;

export class E2EHistoryEncryptionsRaw extends BaseRaw<IE2EHistoryEncryption> implements IE2EHistoryEncryptionsModel {
	constructor(db: Db, trash?: Collection<RocketChatRecordDeleted<IE2EHistoryEncryption>>) {
		super(db, 'e2e_history_encryption', trash);
	}

	async startByRoomId({ _id, ...run }: Omit<IE2EHistoryEncryption, '_updatedAt'>, deadBefore: Date): Promise<boolean> {
		try {
			const { modifiedCount, upsertedCount } = await this.updateOne(
				{ _id, $or: [{ status: { $nin: ['queued', 'running'] } }, { aliveAt: { $lt: deadBefore } }] },
				{ $set: run, $unset: { finishedAt: 1, error: 1 } },
				{ upsert: true },
			);

			return modifiedCount + upsertedCount > 0;
		} catch (error) {
			// The room has a live run: the filter left it out, and the upsert could not take its id.
			if ((error as { code?: number }).code === DUPLICATE_KEY) {
				return false;
			}
			throw error;
		}
	}

	setProgressByRoomId(_id: IE2EHistoryEncryption['_id'], progress: Progress): Promise<UpdateResult> {
		return this.updateOne({ _id }, { $set: { ...progress, aliveAt: new Date() } });
	}

	finishByRoomId(_id: IE2EHistoryEncryption['_id'], status: 'done' | 'failed', error?: string): Promise<UpdateResult> {
		const now = new Date();

		return this.updateOne({ _id }, { $set: { status, aliveAt: now, finishedAt: now, ...(error && { error }) } });
	}

	keepAliveByRoomIds(rids: IE2EHistoryEncryption['_id'][]): Promise<Document | UpdateResult> {
		return this.updateMany({ _id: { $in: rids }, status: { $in: ['queued', 'running'] } }, { $set: { aliveAt: new Date() } });
	}

	findByRoomIds(rids: IE2EHistoryEncryption['_id'][], options?: FindOptions<IE2EHistoryEncryption>): FindCursor<IE2EHistoryEncryption> {
		return this.find({ _id: { $in: rids } }, options);
	}
}
