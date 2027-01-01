import { ClientSafeError } from '@rocket.chat/core-services';
import { isE2EHistoryKeyId } from '@rocket.chat/core-typings';
import type { IRoom, ISubscription, IUser } from '@rocket.chat/core-typings';
import { Rooms, Subscriptions, Users } from '@rocket.chat/models';

import { canAccessRoomIdAsync } from '../../authorization/canAccessRoom';
import { notifyOnSubscriptionChanged } from '../../notifyListener';
import { assertEncryptionIsAvailable } from '../encryptionCandidates';

const PAGE_SIZE = 50;

const senderKeys = async (rid: string, userId: string) => {
	assertEncryptionIsAvailable('shareHistoryKeys');
	const [room, subscription] = await Promise.all([
		Rooms.findOneById<Pick<IRoom, 'encrypted'>>(rid, { projection: { encrypted: 1 } }),
		Subscriptions.findOneByRoomIdAndUserId<Pick<ISubscription, 'E2EKey' | 'oldRoomKeys'>>(rid, userId, {
			projection: { 'E2EKey': 1, 'oldRoomKeys.e2eKeyId': 1, 'oldRoomKeys.ts': 1 },
		}),
	]);
	if (!room?.encrypted || !subscription?.E2EKey || !(await canAccessRoomIdAsync(rid, userId))) {
		throw new ClientSafeError('error-invalid-room', 'Invalid room', { method: 'shareHistoryKeys' });
	}

	return new Map(subscription.oldRoomKeys?.filter(({ e2eKeyId }) => isE2EHistoryKeyId(e2eKeyId)).map(({ e2eKeyId, ts }) => [e2eKeyId, ts]));
};

export type HistoryKeyRecipients = { users: { _id: string; publicKey: string; missing: string[] }[]; next?: string };

export const historyKeyRecipients = async (userId: string, rid: string, after?: string): Promise<HistoryKeyRecipients> => {
	const keys = await senderKeys(rid, userId);
	if (!keys.size) {
		return { users: [] };
	}
	const users = await Subscriptions.findUsersMissingHistoryKeysByRoomId(rid, [...keys.keys()], after, PAGE_SIZE + 1).toArray();
	if (users.length <= PAGE_SIZE) {
		return { users };
	}
	return { users: users.slice(0, PAGE_SIZE), next: users[PAGE_SIZE - 1]._id };
};

export type HistoryKeyDelivery = {
	rid: string;
	uid: string;
	publicKey: string;
	keys: { e2eKeyId: string; E2EKey: string }[];
};

/** A member may be the creator of today's room key and still need yesterday's history. Never replace their current key. */
export const provideHistoryKeys = async (userId: string, { rid, uid, publicKey, keys }: HistoryKeyDelivery): Promise<number> => {
	const owned = await senderKeys(rid, userId);
	if (userId === uid || !(await canAccessRoomIdAsync(rid, uid))) {
		return 0;
	}
	const recipient = await Users.findOneById<Pick<IUser, 'active' | 'e2e'>>(uid, { projection: { 'active': 1, 'e2e.public_key': 1 } });
	if (!recipient?.active || recipient.e2e?.public_key !== publicKey) {
		return 0;
	}

	let added = 0;
	let updated;
	for (const { e2eKeyId, E2EKey } of keys) {
		const ts = owned.get(e2eKeyId);
		if (!ts || !E2EKey.startsWith(e2eKeyId) || !/^[A-Za-z0-9+/]{342}==$/.test(E2EKey.slice(e2eKeyId.length))) {
			continue;
		}
		const subscription = await Subscriptions.addOldRoomKeyByRoomIdAndUserId(rid, uid, { e2eKeyId, E2EKey, ts }, true);
		if (subscription) {
			added++;
			updated = subscription;
		}
	}

	if (updated) {
		void notifyOnSubscriptionChanged(updated);
	}
	return added;
};
