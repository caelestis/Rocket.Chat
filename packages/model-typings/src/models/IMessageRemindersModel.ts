import type { IMessageReminder, MessageReminderGroup } from '@rocket.chat/core-typings';
import type { Document, FindCursor, UpdateResult } from 'mongodb';

import type { IBaseModel } from './IBaseModel';

export interface IMessageRemindersModel extends IBaseModel<IMessageReminder> {
	/** "active" is waiting or delivered but not acted on, newest first; "completed" is ticked or hidden from active, latest first. */
	findOwnByGroup(uid: string, group: MessageReminderGroup, options: { rid?: string; skip: number; limit: number }): FindCursor<IMessageReminder>;
	countOwnByGroup(uid: string, group: MessageReminderGroup, rid?: string): Promise<number>;
	findOneOwnById(_id: string, uid: string): Promise<IMessageReminder | null>;
	findOneOwnPendingByMessageId(uid: string, mid: string): Promise<IMessageReminder | null>;
	countPendingByUserId(uid: string): Promise<number>;
	/** Atomically takes one due pending reminder, so several instances never deliver it twice. */
	claimDue(now: Date): Promise<IMessageReminder | null>;
	markSent(_id: string): Promise<UpdateResult>;
	markDone(_id: string, by: 'mark' | 'hide'): Promise<UpdateResult>;
	hide(_id: string): Promise<UpdateResult>;
	/** Puts a completed reminder back into "in progress", keeping whatever delivery state it had. */
	reopen(_id: string): Promise<UpdateResult>;
	markFailed(_id: string, error: string): Promise<UpdateResult>;
	releaseStuck(before: Date): Promise<Document | UpdateResult>;
	removeByMessageId(mid: string): Promise<Document | UpdateResult>;
}
