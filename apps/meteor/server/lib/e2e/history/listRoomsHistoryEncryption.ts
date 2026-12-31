import type { IE2EHistoryEncryption, IRoom } from '@rocket.chat/core-typings';
import { E2EHistoryEncryptions, Messages, Rooms, Subscriptions } from '@rocket.chat/models';

import { isRunLost } from './runLiveness';
import { ADMINISTERED_ROOM_TYPES } from '../administeredRoomTypes';
import { roomEncryptionBlocker } from '../roomEncryptionBlocker';
import type { RoomEncryptionBlocker } from '../roomEncryptionBlocker';

export type EncryptedRoomSortField = 'name' | 'lm';

type ListedRoomField = '_id' | 't' | 'name' | 'fname' | 'usernames' | 'teamMain' | 'prid' | 'avatarETag' | 'usersCount' | 'lm';

type StoredRoom = Pick<IRoom, ListedRoomField | 'federated'>;

/** The last time the server encrypted the history of a room, as an administrator sees it. */
export type HistoryEncryptionRun = Pick<
	IE2EHistoryEncryption,
	'startedAt' | 'startedBy' | 'finishedAt' | 'total' | 'encrypted' | 'encryptedFiles' | 'skippedFiles' | 'recipients' | 'error'
> & {
	/** `interrupted` stands for a run that was lost with the server that held it and can be started again. */
	status: IE2EHistoryEncryption['status'] | 'interrupted';
};

export type EncryptedRoom = Pick<IRoom, ListedRoomField> & {
	/** Whether the room still stores messages in the clear, from before it was encrypted. */
	hasPlaintextHistory: boolean;
	membersWithKeys: number;
	blocker?: RoomEncryptionBlocker;
	/** Absent when the history of the room was never encrypted. */
	history?: HistoryEncryptionRun;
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

const asSeenByAdministrator = ({ _id, _updatedAt, aliveAt, status, ...run }: IE2EHistoryEncryption, now: Date): HistoryEncryptionRun => ({
	...run,
	status: isRunLost({ status, aliveAt }, now) ? 'interrupted' : status,
});

/** One page of the encrypted rooms, each with what is left of its history in the clear and what was done about it. */
export const listRoomsHistoryEncryption = async ({
	filter,
	sortBy,
	sortDirection,
	offset,
	count,
}: {
	filter?: string;
	sortBy: EncryptedRoomSortField;
	sortDirection: 'asc' | 'desc';
	offset: number;
	count: number;
}): Promise<{ rooms: EncryptedRoom[]; count: number; offset: number; total: number }> => {
	const { cursor, totalCount } = Rooms.findPaginatedEncryptedByTypesAndNameContaining<StoredRoom>(
		[...ADMINISTERED_ROOM_TYPES],
		filter?.trim(),
		{ projection, sort: { [sortBy]: sortDirection === 'asc' ? 1 : -1, _id: 1 }, skip: offset, limit: count },
	);

	const [stored, total] = await Promise.all([cursor.toArray(), totalCount]);

	if (stored.length === 0) {
		return { rooms: [], count: 0, offset, total };
	}

	const rids = stored.map(({ _id }) => _id);

	const [keyHolders, runs, plaintext] = await Promise.all([
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds(rids),
		E2EHistoryEncryptions.findByRoomIds(rids).toArray(),
		Promise.all(rids.map((rid) => Messages.hasPlaintextHistoryByRoomId(rid))),
	]);

	const keyHoldersByRoom = new Map(keyHolders.map(({ _id, count }) => [_id, count]));
	const runsByRoom = new Map(runs.map((run) => [run._id, run]));
	const now = new Date();

	const rooms = stored.map(({ federated, ...room }, index) => {
		const membersWithKeys = keyHoldersByRoom.get(room._id) ?? 0;
		const blocker = roomEncryptionBlocker({ t: room.t, federated }, membersWithKeys);
		const run = runsByRoom.get(room._id);

		return {
			...room,
			hasPlaintextHistory: plaintext[index],
			membersWithKeys,
			...(blocker && { blocker }),
			...(run && { history: asSeenByAdministrator(run, now) }),
		};
	});

	return { rooms, count: rooms.length, offset, total };
};
