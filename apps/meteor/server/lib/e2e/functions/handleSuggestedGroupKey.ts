import { ClientSafeError } from '@rocket.chat/core-services';
import type { ISubscription } from '@rocket.chat/core-typings';
import { Rooms, Subscriptions } from '@rocket.chat/models';

import { notifyOnSubscriptionChangedById, notifyOnRoomChangedById } from '../../notifyListener';

export async function handleSuggestedGroupKey(
	handle: 'accept' | 'reject',
	rid: string,
	userId: string | null,
	method: string,
): Promise<void> {
	if (!userId) {
		throw new ClientSafeError('error-unauthenticated', 'Unauthenticated', { method });
	}

	const sub = await Subscriptions.findOneByRoomIdAndUserId<Pick<ISubscription, '_id' | 'E2ESuggestedKey'>>(rid, userId, {
		projection: { E2ESuggestedKey: 1 },
	});
	if (!sub) {
		throw new ClientSafeError('error-subscription-not-found', 'Subscription not found', { method });
	}

	const suggestedKey = String(sub.E2ESuggestedKey ?? '').trim();
	if (!suggestedKey) {
		throw new ClientSafeError('error-no-suggested-key-available', 'No suggested key available', { method });
	}

	const updated =
		handle === 'accept'
			? await Subscriptions.setGroupE2EKeyAndOldRoomKeys(sub._id, suggestedKey)
			: await Subscriptions.unsetGroupE2ESuggestedKeyAndOldRoomKeys(sub._id, suggestedKey);
	if (!updated.modifiedCount) {
		return;
	}

	void notifyOnSubscriptionChangedById(sub._id);
	const { modifiedCount } =
		handle === 'accept'
			? await Rooms.removeUsersFromE2EEQueueByRoomId(rid, [userId])
			: await Rooms.addUserIdToE2EEQueueByRoomIds([rid], userId);
	if (modifiedCount) {
		void notifyOnRoomChangedById(rid);
	}
}
