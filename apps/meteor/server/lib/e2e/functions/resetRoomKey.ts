import { isE2EHistoryKeyId } from '@rocket.chat/core-typings';
import type { ISubscription, IUser, IRoom } from '@rocket.chat/core-typings';
import { Rooms, Subscriptions, Users } from '@rocket.chat/models';

import { notifyOnRoomChanged, notifyOnSubscriptionChanged, notifyOnSubscriptionChangedByRoomIdAndUserIds } from '../../notifyListener';

/** How many past room keys a member keeps. The keys of a server-encrypted history are kept on top of them, always. */
const KEPT_OLD_ROOM_KEYS = 10;

export async function resetRoomKey(roomId: string, userId: string, newRoomKey: string, newRoomKeyId: string) {
	const user = await Users.findOneById<Pick<IUser, 'e2e'>>(userId, { projection: { e2e: 1 } });
	if (!user) {
		throw new Error('error-user-not-found');
	}

	if (!user.e2e?.private_key || !user.e2e?.public_key) {
		throw new Error('error-user-has-no-keys');
	}

	const room = await Rooms.findOneById<Pick<IRoom, 'e2eKeyId'>>(roomId, { projection: { e2eKeyId: 1 } });
	if (!room) {
		throw new Error('error-room-not-found');
	}

	if (!room.e2eKeyId) {
		throw new Error('error-room-not-encrypted');
	}

	const e2eQueue: IRoom['usersWaitingForE2EKeys'] = [];
	const batch: ISubscription[] = [];
	const previousKeyId = room.e2eKeyId;
	const flush = async () => {
		const members = batch.splice(0);
		await Subscriptions.resetGroupKeys(
			members.map((sub) => ({
				_id: sub._id,
				previousIds: sub.oldRoomKeys?.map(({ e2eKeyId }) => e2eKeyId) ?? [],
				retained: replicateMongoSlice(previousKeyId, sub),
			})),
		);
		const others = members.map(({ u }) => u._id).filter((uid) => uid !== userId);
		if (others.length) {
			await notifyOnSubscriptionChangedByRoomIdAndUserIds(roomId, others);
		}
	};

	for await (const sub of Subscriptions.findWithGroupKeyByRoomId(roomId)) {
		batch.push(sub);
		if (userId !== sub.u._id) {
			pushToLimit(e2eQueue, { userId: sub.u._id, ts: new Date() });
		}
		if (batch.length >= 100) {
			await flush();
		}
	}
	if (batch.length) {
		await flush();
	}

	const roomResult = await Rooms.resetRoomKeyAndSetE2EEQueueByRoomId(roomId, newRoomKeyId, e2eQueue);
	// And set the new key to the user that called the func
	const result = await Subscriptions.setE2EKeyByUserIdAndRoomId(userId, roomId, newRoomKey);

	if (result) {
		void notifyOnSubscriptionChanged(result);
	}
	if (roomResult) {
		void notifyOnRoomChanged(roomResult);
	}
}

export function pushToLimit(
	arr: NonNullable<IRoom['usersWaitingForE2EKeys']>,
	item: NonNullable<IRoom['usersWaitingForE2EKeys']>[number],
	limit = 50,
) {
	if (arr.length < limit) {
		arr.push(item);
	}
}

export function replicateMongoSlice(keyId: string, sub: ISubscription) {
	if (!sub.E2EKey) {
		return;
	}

	if (!sub.oldRoomKeys) {
		return [{ e2eKeyId: keyId, ts: new Date(), E2EKey: sub.E2EKey }];
	}

	const historyKeys = sub.oldRoomKeys.filter(({ e2eKeyId }) => isE2EHistoryKeyId(e2eKeyId));
	const sortedKeys = sub.oldRoomKeys
		.filter(({ e2eKeyId }) => !isE2EHistoryKeyId(e2eKeyId))
		.toSorted((a, b) => b.ts.getTime() - a.ts.getTime());
	sortedKeys.unshift({ e2eKeyId: keyId, ts: new Date(), E2EKey: sub.E2EKey });

	return [...sortedKeys.slice(0, KEPT_OLD_ROOM_KEYS), ...historyKeys];
}
