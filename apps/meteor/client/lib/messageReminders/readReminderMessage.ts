import type { IMessage } from '@rocket.chat/core-typings';
import { getUserDisplayName } from '@rocket.chat/core-typings';

import { sdk } from '../SDKClient';
import { e2e } from '../e2ee/rocketchat.e2e';
import { mapMessageFromApi } from '../utils/mapMessageFromApi';

export type ReminderMessagePreview = {
	author: string;
	text: string;
	ts: Date;
	gone: boolean;
	decrypted: boolean;
};

/** A forwarded or file message keeps its words in the first attachment rather than in `msg`. */
const previewText = (message: IMessage): string => {
	const [first] = message.attachments ?? [];
	return (
		message.msg || first?.description || ('text' in (first ?? {}) ? (first as { text?: string }).text : undefined) || first?.title || ''
	);
};

/** Shows the reminded message the way this device can read it: decrypted with the room key, or a placeholder. */
export const readReminderMessage = async (mid: IMessage['_id'], useRealName: boolean): Promise<ReminderMessagePreview> => {
	let message: IMessage;
	try {
		const { message: raw } = await sdk.rest.get('/v1/chat.getMessage', { msgId: mid });
		message = mapMessageFromApi(raw);
	} catch {
		return { author: '', text: '', ts: new Date(0), gone: true, decrypted: false };
	}

	const author = getUserDisplayName(message.u.name, message.u.username, useRealName) ?? '';

	if (message.t !== 'e2e') {
		return { author, text: previewText(message), ts: message.ts, gone: false, decrypted: true };
	}

	const decrypted = await e2e.decryptMessage(message);
	if (decrypted.e2e !== 'done') {
		return { author, text: '', ts: message.ts, gone: false, decrypted: false };
	}

	return { author, text: previewText(decrypted), ts: message.ts, gone: false, decrypted: true };
};
