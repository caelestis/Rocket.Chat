import type { Serialized } from '@rocket.chat/core-typings';
import type { OperationResult } from '@rocket.chat/rest-typings';

export type UnencryptedRoom = Serialized<OperationResult<'GET', '/v1/e2e.unencryptedRooms'>>['rooms'][number];

export type UnencryptedRoomsSortField = 'name' | 'lm' | 'usersCount';

/** The room types an administrator can narrow the list to. */
export const FILTERABLE_ROOM_TYPES = ['d', 'p', 'c'] as const;

export type FilterableRoomType = (typeof FILTERABLE_ROOM_TYPES)[number];

export const isFilterableRoomType = (type: string): type is FilterableRoomType => FILTERABLE_ROOM_TYPES.some((known) => known === type);

export const canBeEncrypted = (room: Pick<UnencryptedRoom, 'blocker'>): boolean => !room.blocker;
