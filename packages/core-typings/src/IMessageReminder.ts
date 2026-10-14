import type { IE2EEMessage, IMessage } from './IMessage';
import type { IRocketChatRecord } from './IRocketChatRecord';
import type { IRoom } from './IRoom';
import type { IUser } from './IUser';

/** The reminder text already encrypted by the author's client with the key of the DM it will land in. */
export type MessageReminderDelivery = {
	rid: IRoom['_id'];
	content: IE2EEMessage['content'];
};

/** How the lists split reminders; delivery alone never moves one to "completed". */
export type MessageReminderGroup = 'active' | 'completed';

export type MessageReminderStatus = 'pending' | 'sending' | 'sent' | 'failed';

/** A user's request to be reminded about one message; the server keeps the reference, never the text. */
export interface IMessageReminder extends IRocketChatRecord {
	uid: IUser['_id'];
	rid: IRoom['_id'];
	mid: IMessage['_id'];
	remindAt: Date;
	status: MessageReminderStatus;
	delivery?: MessageReminderDelivery;
	/** Set when the user moved it to "completed", by ticking it or by hiding it from "in progress". */
	doneAt?: Date;
	doneBy?: 'mark' | 'hide';
	/** Set when the user hid it from "completed" as well; it then leaves every list. */
	hiddenAt?: Date;
	createdAt: Date;
	sentAt?: Date;
	error?: string;
}
