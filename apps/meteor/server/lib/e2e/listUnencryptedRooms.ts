import type { IMessage, IRoom } from '@rocket.chat/core-typings';
import { Messages, Rooms, Subscriptions } from '@rocket.chat/models';

import type { AdministeredRoomType } from './administeredRoomTypes';
import { roomEncryptionBlocker } from './roomEncryptionBlocker';
import type { RoomEncryptionBlocker } from './roomEncryptionBlocker';

export type UnencryptedRoomType = AdministeredRoomType;

export type UnencryptedRoomSortField = 'name' | 'lm' | 'usersCount';

type ListedRoomField = '_id' | 't' | 'name' | 'fname' | 'usernames' | 'teamMain' | 'prid' | 'avatarETag' | 'usersCount' | 'lm';

type StoredRoom = Pick<IRoom, ListedRoomField | 'federated'>;

export type UnencryptedRoom = Pick<IRoom, ListedRoomField> & {
	/** Active members who own an encryption key pair, so a room key can reach them. */
	membersWithKeys: number;
	/** Absent when encryption was never turned off in the room. */
	disabled?: { at: IMessage['ts']; by: IMessage['u'] };
	blocker?: RoomEncryptionBlocker;
};

const projection = {
	t: 1,
	name: 1,
	fname: 1,
	usernames: 1,
	teamMain: 1,
	prid: 1,
	avatarETag: 1,
	usersCount: 1,
	lm: 1,
	federated: 1,
} as const;

/** One page of the rooms whose messages the server can read, with what an administrator needs to decide about each. */
export const listUnencryptedRooms = async ({
	filter,
	types,
	sortBy,
	sortDirection,
	offset,
	count,
}: {
	filter?: string;
	types: readonly UnencryptedRoomType[];
	sortBy: UnencryptedRoomSortField;
	sortDirection: 'asc' | 'desc';
	offset: number;
	count: number;
}): Promise<{ rooms: UnencryptedRoom[]; count: number; offset: number; total: number }> => {
	const { cursor, totalCount } = Rooms.findPaginatedUnencryptedByTypesAndNameContaining<StoredRoom>([...types], filter?.trim(), {
		projection,
		sort: { [sortBy]: sortDirection === 'asc' ? 1 : -1, _id: 1 },
		skip: offset,
		limit: count,
	});

	const [stored, total] = await Promise.all([cursor.toArray(), totalCount]);

	if (stored.length === 0) {
		return { rooms: [], count: 0, offset, total };
	}

	const rids = stored.map(({ _id }) => _id);

	const [keyHolders, lastDisabling] = await Promise.all([
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds(rids),
		Messages.findLatestOfTypeByRoomIds(rids, 'room_e2e_disabled'),
	]);

	const keyHoldersByRoom = new Map(keyHolders.map(({ _id, count }) => [_id, count]));
	const disablingByRoom = new Map(lastDisabling.map(({ _id, ts, u }) => [_id, { at: ts, by: u }]));

	const rooms = stored.map(({ federated, ...room }) => {
		const membersWithKeys = keyHoldersByRoom.get(room._id) ?? 0;
		const disabled = disablingByRoom.get(room._id);
		const blocker = roomEncryptionBlocker({ t: room.t, federated }, membersWithKeys);

		return { ...room, membersWithKeys, ...(disabled && { disabled }), ...(blocker && { blocker }) };
	});

	return { rooms, count: rooms.length, offset, total };
};
