import { ClientSafeError } from '@rocket.chat/core-services';
import type { ISubscription } from '@rocket.chat/core-typings';
import { Rooms, Subscriptions } from '@rocket.chat/models';

import { notifyOnSubscriptionChangedById, notifyOnRoomChangedById } from '../../notifyListener';

/**
 * The old room keys a member ends up with when they accept a suggestion: the ones they have plus
 * the suggested ones they lack. `undefined` when the suggestion brings nothing they lack.
 */
const withSuggestedOldKeys = (
	own: ISubscription['oldRoomKeys'],
	suggested: ISubscription['suggestedOldRoomKeys'],
): ISubscription['oldRoomKeys'] => {
	if (!own?.length) {
		return suggested;
	}

	const owned = new Set(own.map(({ e2eKeyId }) => e2eKeyId));
	const lacking = suggested?.filter(({ e2eKeyId }) => !owned.has(e2eKeyId)) ?? [];

	return lacking.length > 0 ? [...own, ...lacking] : undefined;
};

export async function handleSuggestedGroupKey(
	handle: 'accept' | 'reject',
	rid: string,
	userId: string | null,
	method: string,
): Promise<void> {
	if (!userId) {
		throw new ClientSafeError('error-unauthenticated', 'Unauthenticated', { method });
	}

	const sub = await Subscriptions.findOneByRoomIdAndUserId(rid, userId);
	if (!sub) {
		throw new ClientSafeError('error-subscription-not-found', 'Subscription not found', { method });
	}

	const suggestedKey = String(sub.E2ESuggestedKey ?? '').trim();
	if (!suggestedKey) {
		throw new ClientSafeError('error-no-suggested-key-available', 'No suggested key available', { method });
	}

	if (handle === 'accept') {
		await Subscriptions.setGroupE2EKeyAndOldRoomKeys(
			sub._id,
			suggestedKey,
			withSuggestedOldKeys(sub.oldRoomKeys, sub.suggestedOldRoomKeys),
		);
		const { modifiedCount } = await Rooms.removeUsersFromE2EEQueueByRoomId(sub.rid, [userId]);
		if (modifiedCount) {
			void notifyOnRoomChangedById(sub.rid);
		}
	}

	if (handle === 'reject') {
		const { modifiedCount } = await Rooms.addUserIdToE2EEQueueByRoomIds([sub.rid], userId);
		if (modifiedCount) {
			void notifyOnRoomChangedById(sub.rid);
		}
	}

	const { modifiedCount } = await Subscriptions.unsetGroupE2ESuggestedKeyAndOldRoomKeys(sub._id);
	if (modifiedCount) {
		void notifyOnSubscriptionChangedById(sub._id);
	}
}
