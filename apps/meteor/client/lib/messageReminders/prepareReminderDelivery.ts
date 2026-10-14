import type { IRoom, MessageReminderDelivery } from '@rocket.chat/core-typings';

import { sdk } from '../SDKClient';
import { e2e } from '../e2ee/rocketchat.e2e';
import type { E2ERoom } from '../e2ee/rocketchat.e2e.room';

const KEY_TIMEOUT_MS = 15 * 1000;

const whenReady = (room: E2ERoom): Promise<boolean> =>
	new Promise((resolve) => {
		if (room.isReady()) {
			resolve(true);
			return;
		}
		const timer = setTimeout(() => resolve(false), KEY_TIMEOUT_MS);
		const check = () => {
			if (room.isReady()) {
				clearTimeout(timer);
				room.off('STATE_CHANGED', check);
				resolve(true);
			}
		};
		room.on('STATE_CHANGED', check);
	});

/**
 * Encrypts the reminder note with the key of the user's DM with the bot, so the server
 * only ever stores and replays ciphertext. Resolves to nothing when that DM is not encrypted
 * or its key cannot be obtained, in which case the server falls back to a bare link.
 */
export const prepareReminderDelivery = async (text: string): Promise<MessageReminderDelivery | undefined> => {
	let rid: IRoom['_id'];
	try {
		({
			room: { _id: rid },
		} = await sdk.rest.post('/v1/im.create', { username: 'rocket.cat' }));
	} catch {
		return undefined;
	}

	const e2eRoom = await e2e.getInstanceByRoomId(rid);
	if (!e2eRoom || !(await whenReady(e2eRoom))) {
		return undefined;
	}

	return { rid, content: await e2eRoom.encryptMessageContent({ msg: text }) };
};
