import type { IE2EEMessage, IMessage } from './IMessage';
import type { IRocketChatRecord } from './IRocketChatRecord';
import type { IRoom } from './IRoom';
import type { IUser } from './IUser';

/** One upload already stored for the room, confirmed into a message when the schedule fires. */
export type ScheduledMessageFile = {
	fileId: string;
	fileName?: string;
	description?: string;
	fileContent?: IE2EEMessage['content'];
};

/** Exactly what the client would have posted to `chat.sendMessage`, encrypted when the room is. */
export type ScheduledMessagePayload = {
	_id: IMessage['_id'];
	msg: string;
	tmid?: IMessage['_id'];
	t?: 'e2e';
	content?: IE2EEMessage['content'];
	e2eMentions?: IMessage['e2eMentions'];
};

export type ScheduledMessageStatus = 'pending' | 'sending' | 'sent' | 'failed';

export interface IScheduledMessage extends IRocketChatRecord {
	rid: IRoom['_id'];
	uid: IUser['_id'];
	scheduledAt: Date;
	status: ScheduledMessageStatus;
	message: ScheduledMessagePayload;
	files: ScheduledMessageFile[];
	createdAt: Date;
	sentAt?: Date;
	sentMessageId?: IMessage['_id'];
	error?: string;
}
