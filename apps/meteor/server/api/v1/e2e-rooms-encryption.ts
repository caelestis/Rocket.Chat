import {
	ajv,
	ajvQuery,
	validateBadRequestErrorResponse,
	validateForbiddenErrorResponse,
	validateUnauthorizedErrorResponse,
} from '@rocket.chat/rest-typings';

import type { E2eHistoryEndpoints } from './e2e-history';
import { ADMINISTERED_ROOM_TYPES } from '../../lib/e2e/administeredRoomTypes';
import { enableRoomsEncryption } from '../../lib/e2e/enableRoomsEncryption';
import type { EnableRoomsEncryptionResult } from '../../lib/e2e/enableRoomsEncryption';
import { listRoomsHistoryEncryption } from '../../lib/e2e/history/listRoomsHistoryEncryption';
import type { EncryptedRoom, EncryptedRoomSortField } from '../../lib/e2e/history/listRoomsHistoryEncryption';
import { countRoomsHistoryFiles, startRoomsHistoryEncryption } from '../../lib/e2e/history/startRoomsHistoryEncryption';
import type { StartRoomsHistoryEncryptionResult } from '../../lib/e2e/history/startRoomsHistoryEncryption';
import { listUnencryptedRooms } from '../../lib/e2e/listUnencryptedRooms';
import type { UnencryptedRoom, UnencryptedRoomSortField, UnencryptedRoomType } from '../../lib/e2e/listUnencryptedRooms';
import type { ExtractRoutesFromAPI } from '../ApiClass';
import { API } from '../api';
import { getPaginationItems } from '../lib/getPaginationItems';

const ROOM_TYPES: UnencryptedRoomType[] = [...ADMINISTERED_ROOM_TYPES];

const MAX_ROOMS_PER_REQUEST = 500;

const errorResponses = {
	400: validateBadRequestErrorResponse,
	401: validateUnauthorizedErrorResponse,
	403: validateForbiddenErrorResponse,
};

type UnencryptedRoomsQuery = {
	filter?: string;
	types?: UnencryptedRoomType[];
	sortBy?: UnencryptedRoomSortField;
	sortDirection?: 'asc' | 'desc';
	offset?: number;
	count?: number;
};

type EncryptedRoomsQuery = {
	filter?: string;
	sortBy?: EncryptedRoomSortField;
	sortDirection?: 'asc' | 'desc';
	offset?: number;
	count?: number;
};

const roomIdsBody = ajv.compile<{ rids: string[] }>({
	type: 'object',
	properties: {
		rids: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, maxItems: MAX_ROOMS_PER_REQUEST },
	},
	required: ['rids'],
	additionalProperties: false,
});

const skippedRooms = {
	type: 'array',
	items: {
		type: 'object',
		properties: { rid: { type: 'string' }, reason: { type: 'string' } },
		required: ['rid', 'reason'],
		additionalProperties: false,
	},
} as const;

const pageOf = (items: 'rooms') =>
	({
		type: 'object',
		properties: {
			[items]: { type: 'array', items: { type: 'object' } },
			count: { type: 'number' },
			offset: { type: 'number' },
			total: { type: 'number' },
			success: { type: 'boolean', enum: [true] },
		},
		required: [items, 'count', 'offset', 'total', 'success'],
		additionalProperties: false,
	}) as const;

/**
 * The administration view of the rooms whose messages are not end-to-end encrypted, or were not
 * always, and the means to encrypt them without being a member. They need their own permission
 * because they reach every room of the workspace, including direct messages between other people.
 */
const e2eRoomsEncryptionEndpoints = API.v1
	.get(
		'e2e.unencryptedRooms',
		{
			authRequired: true,
			permissionsRequired: ['force-room-e2e-encryption'],
			query: ajvQuery.compile<UnencryptedRoomsQuery>({
				type: 'object',
				properties: {
					filter: { type: 'string', nullable: true },
					types: { type: 'array', items: { type: 'string', enum: ROOM_TYPES }, minItems: 1, nullable: true },
					sortBy: { type: 'string', enum: ['name', 'lm', 'usersCount'], nullable: true },
					sortDirection: { type: 'string', enum: ['asc', 'desc'], nullable: true },
					offset: { type: 'number', nullable: true },
					count: { type: 'number', nullable: true },
				},
				additionalProperties: false,
			}),
			response: {
				200: ajv.compile<{ rooms: UnencryptedRoom[]; count: number; offset: number; total: number }>(pageOf('rooms')),
				...errorResponses,
			},
		},
		async function action() {
			const { filter, types = ROOM_TYPES, sortBy = 'lm', sortDirection = 'desc' } = this.queryParams;
			const { offset, count } = await getPaginationItems(this.queryParams);

			return API.v1.success(await listUnencryptedRooms({ filter, types, sortBy, sortDirection, offset, count }));
		},
	)
	.post(
		'e2e.enableRoomsEncryption',
		{
			authRequired: true,
			permissionsRequired: ['force-room-e2e-encryption'],
			body: roomIdsBody,
			response: {
				200: ajv.compile<EnableRoomsEncryptionResult>({
					type: 'object',
					properties: {
						enabled: { type: 'array', items: { type: 'string' } },
						skipped: skippedRooms,
						success: { type: 'boolean', enum: [true] },
					},
					required: ['enabled', 'skipped', 'success'],
					additionalProperties: false,
				}),
				...errorResponses,
			},
		},
		async function action() {
			return API.v1.success(await enableRoomsEncryption(this.bodyParams.rids, this.user));
		},
	)
	.get(
		'e2e.encryptedRooms',
		{
			authRequired: true,
			permissionsRequired: ['force-room-e2e-encryption'],
			query: ajvQuery.compile<EncryptedRoomsQuery>({
				type: 'object',
				properties: {
					filter: { type: 'string', nullable: true },
					sortBy: { type: 'string', enum: ['name', 'lm'], nullable: true },
					sortDirection: { type: 'string', enum: ['asc', 'desc'], nullable: true },
					offset: { type: 'number', nullable: true },
					count: { type: 'number', nullable: true },
				},
				additionalProperties: false,
			}),
			response: {
				200: ajv.compile<{ rooms: EncryptedRoom[]; count: number; offset: number; total: number }>(pageOf('rooms')),
				...errorResponses,
			},
		},
		async function action() {
			const { filter, sortBy = 'lm', sortDirection = 'desc' } = this.queryParams;
			const { offset, count } = await getPaginationItems(this.queryParams);

			return API.v1.success(await listRoomsHistoryEncryption({ filter, sortBy, sortDirection, offset, count }));
		},
	)
	.post(
		'e2e.countHistoryFiles',
		{
			authRequired: true,
			permissionsRequired: ['force-room-e2e-encryption'],
			body: roomIdsBody,
			response: {
				200: ajv.compile<{ files: number }>({
					type: 'object',
					properties: { files: { type: 'number' }, success: { type: 'boolean', enum: [true] } },
					required: ['files', 'success'],
					additionalProperties: false,
				}),
				...errorResponses,
			},
		},
		async function action() {
			return API.v1.success({ files: await countRoomsHistoryFiles(this.bodyParams.rids) });
		},
	)
	.post(
		'e2e.encryptRoomsHistory',
		{
			authRequired: true,
			permissionsRequired: ['force-room-e2e-encryption'],
			body: roomIdsBody,
			response: {
				200: ajv.compile<StartRoomsHistoryEncryptionResult>({
					type: 'object',
					properties: {
						started: { type: 'array', items: { type: 'string' } },
						skipped: skippedRooms,
						success: { type: 'boolean', enum: [true] },
					},
					required: ['started', 'skipped', 'success'],
					additionalProperties: false,
				}),
				...errorResponses,
			},
		},
		async function action() {
			return API.v1.success(await startRoomsHistoryEncryption(this.bodyParams.rids, this.user));
		},
	);

export type E2eRoomsEncryptionEndpoints = ExtractRoutesFromAPI<typeof e2eRoomsEncryptionEndpoints>;

declare module '@rocket.chat/rest-typings' {
	interface Endpoints extends E2eRoomsEncryptionEndpoints, E2eHistoryEndpoints {}
}
