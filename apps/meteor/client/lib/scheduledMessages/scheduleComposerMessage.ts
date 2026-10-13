import type { IRoom } from '@rocket.chat/core-typings';

import { buildScheduledPayload } from './buildScheduledPayload';
import { sdk } from '../SDKClient';
import type { ChatAPI } from '../chats/ChatAPI';

/** Schedules the composer's current content for the given time and empties the composer on success. */
export const scheduleComposerMessage = async (chat: ChatAPI, room: Pick<IRoom, '_id'>, scheduledAt: Date): Promise<void> => {
	const { message, files } = await buildScheduledPayload(chat, room);

	await sdk.rest.post('/v1/scheduledMessages.create', { rid: room._id, scheduledAt: scheduledAt.toISOString(), message, files });

	chat.composer?.dismissAllQuotedMessages();
	for (const upload of chat.composer?.uploads.get() ?? []) {
		chat.composer?.uploads.removeUpload(upload.id);
	}
	chat.composer?.clear();
};
