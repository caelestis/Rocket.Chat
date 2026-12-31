import { ClientSafeError } from '@rocket.chat/core-services';
import type { IRoom } from '@rocket.chat/core-typings';
import { Rooms, Subscriptions } from '@rocket.chat/models';

import { isAdministeredRoomType } from './administeredRoomTypes';
import { settings } from '../../settings';

export type EncryptionCandidate = Pick<IRoom, '_id' | 't' | 'encrypted' | 'federated'> & {
	/** Active members who own an encryption key pair. */
	membersWithKeys: number;
};

export const assertEncryptionIsAvailable = (caller: string): void => {
	if (!settings.get<boolean>('E2E_Enable')) {
		throw new ClientSafeError('error-e2e-disabled', 'End-to-end encryption is turned off in this workspace', { function: caller });
	}
};

/**
 * The rooms an administrator asked to act on, by id. A room of a kind the administration does
 * not handle, like an omnichannel conversation, is left out as if it did not exist.
 */
export const findEncryptionCandidates = async (rids: IRoom['_id'][]): Promise<Map<IRoom['_id'], EncryptionCandidate>> => {
	const found = await Rooms.findByIds<Pick<IRoom, '_id' | 't' | 'encrypted' | 'federated'>>(rids, {
		projection: { t: 1, encrypted: 1, federated: 1 },
	}).toArray();
	const rooms = found.filter(({ t }) => isAdministeredRoomType(t));

	const keyHolders = await Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds(rooms.map(({ _id }) => _id));
	const keyHoldersByRoom = new Map(keyHolders.map(({ _id, count }) => [_id, count]));

	return new Map(rooms.map((room) => [room._id, { ...room, membersWithKeys: keyHoldersByRoom.get(room._id) ?? 0 }]));
};
