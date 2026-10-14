import type { IMessageReminder, MessageReminderGroup, RocketChatRecordDeleted } from '@rocket.chat/core-typings';
import type { IMessageRemindersModel } from '@rocket.chat/model-typings';
import type { Collection, Db, Document, Filter, FindCursor, IndexDescription, UpdateResult } from 'mongodb';

import { BaseRaw } from './BaseRaw';

const HIDDEN_RETENTION_SECONDS = 30 * 24 * 60 * 60;

export class MessageRemindersRaw extends BaseRaw<IMessageReminder> implements IMessageRemindersModel {
	constructor(db: Db, trash?: Collection<RocketChatRecordDeleted<IMessageReminder>>) {
		super(db, 'message_reminder', trash);
	}

	protected override modelIndexes(): IndexDescription[] {
		return [
			{ key: { uid: 1, doneAt: 1, remindAt: -1 } },
			{ key: { uid: 1, rid: 1, doneAt: 1, remindAt: -1 } },
			{ key: { mid: 1 } },
			{ key: { status: 1, remindAt: 1 } },
			{ key: { hiddenAt: 1 }, sparse: true, expireAfterSeconds: HIDDEN_RETENTION_SECONDS },
		];
	}

	private groupFilter(uid: string, group: MessageReminderGroup, rid?: string): Filter<IMessageReminder> {
		return { uid, ...(rid && { rid }), hiddenAt: { $exists: false }, doneAt: { $exists: group === 'completed' } };
	}

	findOwnByGroup(uid: string, group: MessageReminderGroup, { rid, skip, limit }: { rid?: string; skip: number; limit: number }): FindCursor<IMessageReminder> {
		return this.find(this.groupFilter(uid, group, rid), { sort: group === 'completed' ? { doneAt: -1 } : { remindAt: -1 }, skip, limit });
	}

	countOwnByGroup(uid: string, group: MessageReminderGroup, rid?: string): Promise<number> {
		return this.countDocuments(this.groupFilter(uid, group, rid));
	}

	findOneOwnById(_id: string, uid: string): Promise<IMessageReminder | null> {
		return this.findOne({ _id, uid });
	}

	findOneOwnPendingByMessageId(uid: string, mid: string): Promise<IMessageReminder | null> {
		return this.findOne({ uid, mid, status: 'pending', doneAt: { $exists: false } });
	}

	countPendingByUserId(uid: string): Promise<number> {
		return this.countDocuments({ uid, status: 'pending', doneAt: { $exists: false } });
	}

	claimDue(now: Date): Promise<IMessageReminder | null> {
		return this.findOneAndUpdate(
			{ status: 'pending', remindAt: { $lte: now }, doneAt: { $exists: false } },
			{ $set: { status: 'sending', _updatedAt: new Date() } },
			{ sort: { remindAt: 1 }, returnDocument: 'after' },
		);
	}

	markSent(_id: string): Promise<UpdateResult> {
		return this.updateOne({ _id }, { $set: { status: 'sent', sentAt: new Date(), _updatedAt: new Date() }, $unset: { error: 1 } });
	}

	markDone(_id: string, by: 'mark' | 'hide'): Promise<UpdateResult> {
		return this.updateOne({ _id, doneAt: { $exists: false } }, { $set: { doneAt: new Date(), doneBy: by, _updatedAt: new Date() } });
	}

	hide(_id: string): Promise<UpdateResult> {
		return this.updateOne({ _id }, { $set: { hiddenAt: new Date(), _updatedAt: new Date() } });
	}

	reopen(_id: string): Promise<UpdateResult> {
		return this.updateOne({ _id, hiddenAt: { $exists: false } }, { $set: { _updatedAt: new Date() }, $unset: { doneAt: 1, doneBy: 1 } });
	}

	markFailed(_id: string, error: string): Promise<UpdateResult> {
		return this.updateOne({ _id }, { $set: { status: 'failed', error, _updatedAt: new Date() } });
	}

	releaseStuck(before: Date): Promise<Document | UpdateResult> {
		return this.updateMany({ status: 'sending', _updatedAt: { $lt: before } }, { $set: { status: 'pending', _updatedAt: new Date() } });
	}

	removeByMessageId(mid: string): Promise<Document | UpdateResult> {
		return this.deleteMany({ mid });
	}
}
