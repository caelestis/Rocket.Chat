import type { IRoom } from '@rocket.chat/core-typings';

/** The kinds of room the encryption administration lists and acts on. */
export const ADMINISTERED_ROOM_TYPES = ['c', 'p', 'd'] as const satisfies readonly IRoom['t'][];

export type AdministeredRoomType = (typeof ADMINISTERED_ROOM_TYPES)[number];

export const isAdministeredRoomType = (type: IRoom['t']): type is AdministeredRoomType =>
	ADMINISTERED_ROOM_TYPES.some((administered) => administered === type);
