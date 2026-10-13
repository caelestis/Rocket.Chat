import type { IScheduledMessage, RocketChatRecordDeleted } from '@rocket.chat/core-typings';
import type { IScheduledMessagesModel } from '@rocket.chat/model-typings';
import type { Collection, Db, Document, FindCursor, IndexDescription, UpdateResult } from 'mongodb';

import { BaseRaw } from './BaseRaw';

const SENT_RETENTION_SECONDS = 7 * 24 * 60 * 60;

export class ScheduledMessagesRaw extends BaseRaw<IScheduledMessage> implements IScheduledMessagesModel {
	constructor(db: Db, trash?: Collection<RocketChatRecordDeleted<IScheduledMessage>>) {
		super(db, 'scheduled_message', trash);
	}

	protected override modelIndexes(): IndexDescription[] {
		return [
			{ key: { uid: 1, rid: 1 } },
			{ key: { status: 1, scheduledAt: 1 } },
			{ key: { sentAt: 1 }, sparse: true, expireAfterSeconds: SENT_RETENTION_SECONDS },
		];
	}

	findOwnByRoomId(uid: string, rid: string): FindCursor<IScheduledMessage> {
		return this.find({ uid, rid, status: { $ne: 'sent' } }, { sort: { scheduledAt: 1 } });
	}

	findOneOwnById(_id: string, uid: string): Promise<IScheduledMessage | null> {
		return this.findOne({ _id, uid });
	}

	countPendingByUserId(uid: string): Promise<number> {
		return this.countDocuments({ uid, status: 'pending' });
	}

	claimDue(now: Date): Promise<IScheduledMessage | null> {
		return this.findOneAndUpdate(
			{ status: 'pending', scheduledAt: { $lte: now } },
			{ $set: { status: 'sending', _updatedAt: new Date() } },
			{ sort: { scheduledAt: 1 }, returnDocument: 'after' },
		);
	}

	claimById(_id: string): Promise<IScheduledMessage | null> {
		return this.findOneAndUpdate(
			{ _id, status: { $in: ['pending', 'failed'] } },
			{ $set: { status: 'sending', _updatedAt: new Date() } },
			{ returnDocument: 'after' },
		);
	}

	markSent(_id: string, sentMessageId: string): Promise<UpdateResult> {
		return this.updateOne({ _id }, { $set: { status: 'sent', sentAt: new Date(), sentMessageId, _updatedAt: new Date() }, $unset: { error: 1 } });
	}

	markFailed(_id: string, error: string): Promise<UpdateResult> {
		return this.updateOne({ _id }, { $set: { status: 'failed', error, _updatedAt: new Date() } });
	}

	releaseStuck(before: Date): Promise<Document | UpdateResult> {
		return this.updateMany({ status: 'sending', _updatedAt: { $lt: before } }, { $set: { status: 'pending', _updatedAt: new Date() } });
	}
}
