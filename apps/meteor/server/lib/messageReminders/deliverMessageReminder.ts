import type { IMessageReminder, IRoom, IUser } from '@rocket.chat/core-typings';
import { MessageReminders, Messages, Rooms, Users } from '@rocket.chat/models';

import { createDirectMessage } from '../../meteor-methods/messages/createDirectMessage';
import { settings } from '../../settings';
import { canAccessRoomAsync } from '../authorization/canAccessRoom';
import { i18n } from '../i18n';
import { SystemLogger } from '../logger/system';
import { sendMessage } from '../messages/sendMessage';
import { roomCoordinator } from '../rooms/roomCoordinator';
import { getURL } from '../utils/getURL';

const STUCK_AFTER_MS = 10 * 60 * 1000;
const BOT_ID = 'rocket.cat';

/** Value of `bot.i` on delivered reminders; the client recognises them by it. */
export const REMINDER_BOT_MARKER = 'message-reminder';

const permalinkFor = (room: IRoom, mid: string): string =>
	getURL(`${roomCoordinator.getRouteLink(room.t, room)}?msg=${mid}`, { full: true });

/** The reminder text only ever carries a link: the quote under it is decrypted by the reader's own client. */
const reminderText = async (record: IMessageReminder, lng: string): Promise<string> => {
	const [room, message] = await Promise.all([
		Rooms.findOneById(record.rid),
		Messages.findOneById(record.mid, { projection: { _id: 1, rid: 1 } }),
	]);

	if (!room || message?.rid !== record.rid) {
		return i18n.t('Message_reminder_message_gone', { lng });
	}

	return `${i18n.t('Message_reminder_due', { lng })}\n${permalinkFor(room, record.mid)}`;
};

/**
 * Delivers one claimed reminder as a direct message from the bot, which the usual
 * notification pipeline turns into desktop and push alerts. Marks the record sent or
 * failed; it never throws.
 */
export const deliverMessageReminder = async (record: IMessageReminder): Promise<void> => {
	try {
		const [bot, user] = await Promise.all([
			Users.findOneById<Pick<IUser, '_id' | 'username' | 'name'>>(BOT_ID, { projection: { _id: 1, username: 1, name: 1 } }),
			Users.findOneById(record.uid, { projection: { services: 0 } }),
		]);
		if (!bot) {
			throw new Error('error-bot-missing');
		}
		if (!user?.username || !user.active) {
			throw new Error('error-user-inactive');
		}

		const sourceRoom = await Rooms.findOneById(record.rid);
		if (!sourceRoom || !(await canAccessRoomAsync(sourceRoom, user))) {
			throw new Error('error-not-allowed');
		}

		const rid = record.delivery?.rid ?? (await createDirectMessage([user.username], BOT_ID)).rid;
		const room = await Rooms.findOneById(rid);
		if (!room) {
			throw new Error('error-room-missing');
		}

		// The bot has no E2EE keys, so it goes through the low-level sender that does not require
		// encryption. Normally the client already encrypted the note with the DM key and the bot only
		// replays it; without that, the note is a bare link. The marker lets the reader's client build
		// the quote itself, since the bot cannot read the source room.
		const note = record.delivery
			? { msg: '', t: 'e2e' as const, content: record.delivery.content }
			: { msg: await reminderText(record, user.language || settings.get<string>('Language') || 'en') };
		await sendMessage(bot, { rid, ...note, bot: { i: REMINDER_BOT_MARKER } }, room);

		await MessageReminders.markSent(record._id);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		SystemLogger.error({ msg: 'Message reminder delivery failed', reminderId: record._id, err: error });
		await MessageReminders.markFailed(record._id, reason);
	}
};

/** Runs every minute: delivers everything due, one claim at a time, and frees records a dead process left behind. */
export const dispatchDueMessageReminders = async (): Promise<void> => {
	if (!settings.get<boolean>('MessageReminders_Enabled')) {
		return;
	}

	await MessageReminders.releaseStuck(new Date(Date.now() - STUCK_AFTER_MS));

	for (;;) {
		const record = await MessageReminders.claimDue(new Date());
		if (!record) {
			return;
		}
		await deliverMessageReminder(record);
	}
};
