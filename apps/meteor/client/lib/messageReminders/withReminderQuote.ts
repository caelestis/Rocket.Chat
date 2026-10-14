import type { IE2EEMessage, IMessage } from '@rocket.chat/core-typings';
import { isQuoteAttachment } from '@rocket.chat/core-typings';

/** Mirrors the marker the server puts on delivered reminders. */
export const REMINDER_BOT_MARKER = 'message-reminder';

export const isReminderMessage = (message: IMessage): boolean => message.bot?.i === REMINDER_BOT_MARKER;

/**
 * The bot that delivers reminders cannot read the room it points to, so the server never
 * attaches the quote; the reader's client builds it from the permalink instead.
 */
export const withReminderQuote = async (
	message: IMessage,
	parseQuoteAttachment: (message: IE2EEMessage) => Promise<IE2EEMessage>,
): Promise<IMessage> => {
	if (!isReminderMessage(message) || message.attachments?.some(isQuoteAttachment)) {
		return message;
	}

	try {
		return await parseQuoteAttachment({ ...message } as IE2EEMessage);
	} catch {
		return message;
	}
};
