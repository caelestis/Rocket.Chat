import type { IRoom, ISubscription } from '@rocket.chat/core-typings';
import { Rooms, Subscriptions } from '@rocket.chat/models';
import { ajv, validateBadRequestErrorResponse, validateUnauthorizedErrorResponse } from '@rocket.chat/rest-typings';

import type { ExtractRoutesFromAPI } from '../ApiClass';
import { API } from '../api';

type CommonRoom = Pick<IRoom, '_id' | 't' | 'name' | 'fname' | 'teamMain' | 'prid' | 'encrypted' | 'u'>;

type RoomIdOfSubscription = Pick<ISubscription, '_id' | 'rid'>;

/** Direct messages are left out: the two people already know they talk to each other. */
const SHARED_ROOM_TYPES: ISubscription['t'][] = ['c', 'p'];

const labelOf = (room: CommonRoom): string => room.fname || room.name || '';

/**
 * Channels, private groups, teams and discussions the caller shares with another user.
 * Only rooms the caller is a member of are ever looked at, so nothing is revealed that
 * the caller could not read in those rooms' member lists.
 */
const usersCommonRoomsEndpoints = API.v1.get(
	'users.commonRooms',
	{
		authRequired: true,
		query: ajv.compile<{ userId: string }>({
			type: 'object',
			properties: {
				userId: { type: 'string', minLength: 1 },
			},
			required: ['userId'],
			additionalProperties: false,
		}),
		response: {
			200: ajv.compile<{ rooms: CommonRoom[] }>({
				type: 'object',
				properties: {
					rooms: {
						type: 'array',
						items: {
							type: 'object',
							properties: {
								_id: { type: 'string' },
								t: { type: 'string' },
								name: { type: 'string' },
								fname: { type: 'string' },
								teamMain: { type: 'boolean' },
								prid: { type: 'string' },
								encrypted: { type: 'boolean' },
								u: { type: 'object' },
							},
							required: ['_id', 't', 'u'],
						},
					},
					success: { type: 'boolean', enum: [true] },
				},
				required: ['rooms', 'success'],
				additionalProperties: false,
			}),
			400: validateBadRequestErrorResponse,
			401: validateUnauthorizedErrorResponse,
		},
	},
	async function action() {
		const { userId } = this.queryParams;

		const mine = await Subscriptions.findByUserIdAndTypes<RoomIdOfSubscription>(this.userId, SHARED_ROOM_TYPES, {
			projection: { rid: 1 },
		}).toArray();

		if (mine.length === 0) {
			return API.v1.success({ rooms: [] });
		}

		const theirs = await Subscriptions.findByUserIdAndRoomIds<RoomIdOfSubscription>(
			userId,
			mine.map(({ rid }) => rid),
			{ projection: { rid: 1 } },
		).toArray();

		if (theirs.length === 0) {
			return API.v1.success({ rooms: [] });
		}

		const rooms = await Rooms.findByIds<CommonRoom>(
			theirs.map(({ rid }) => rid),
			{ projection: { t: 1, name: 1, fname: 1, teamMain: 1, prid: 1, encrypted: 1, u: 1 } },
		).toArray();

		rooms.sort((a, b) => labelOf(a).localeCompare(labelOf(b)));

		return API.v1.success({ rooms });
	},
);

export type UsersCommonRoomsEndpoints = ExtractRoutesFromAPI<typeof usersCommonRoomsEndpoints>;

declare module '@rocket.chat/rest-typings' {
	interface Endpoints extends UsersCommonRoomsEndpoints {}
}
