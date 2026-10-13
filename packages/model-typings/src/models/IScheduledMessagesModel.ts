import type { IScheduledMessage } from '@rocket.chat/core-typings';
import type { Document, FindCursor, UpdateResult } from 'mongodb';

import type { IBaseModel } from './IBaseModel';

export interface IScheduledMessagesModel extends IBaseModel<IScheduledMessage> {
	findOwnByRoomId(uid: string, rid: string): FindCursor<IScheduledMessage>;
	findOneOwnById(_id: string, uid: string): Promise<IScheduledMessage | null>;
	countPendingByUserId(uid: string): Promise<number>;
	/** Atomically takes one due pending record for sending, so several instances never send it twice. */
	claimDue(now: Date): Promise<IScheduledMessage | null>;
	claimById(_id: string): Promise<IScheduledMessage | null>;
	markSent(_id: string, sentMessageId: string): Promise<UpdateResult>;
	markFailed(_id: string, error: string): Promise<UpdateResult>;
	releaseStuck(before: Date): Promise<Document | UpdateResult>;
}
