import {
	ajv,
	ajvQuery,
	validateBadRequestErrorResponse,
	validateForbiddenErrorResponse,
	validateUnauthorizedErrorResponse,
} from '@rocket.chat/rest-typings';

import { resolveHistoryFiles } from '../../lib/e2e/history/resolveHistoryFiles';
import type { HistoryFileResult, PreviousQuote } from '../../lib/e2e/history/resolveHistoryFiles';
import { historyKeyRecipients, provideHistoryKeys } from '../../lib/e2e/history/shareHistoryKeys';
import type { HistoryKeyDelivery, HistoryKeyRecipients } from '../../lib/e2e/history/shareHistoryKeys';
import type { ExtractRoutesFromAPI } from '../ApiClass';
import { API } from '../api';

const id = { type: 'string', minLength: 1, maxLength: 256 } as const;
const publicKey = { type: 'string', minLength: 1, maxLength: 8192 } as const;
const success = { type: 'boolean', enum: [true] } as const;
const errorResponses = {
	400: validateBadRequestErrorResponse,
	401: validateUnauthorizedErrorResponse,
	403: validateForbiddenErrorResponse,
};

const historyEndpoints = API.v1
	.get(
		'e2e.historyKeyRecipients',
		{
			authRequired: true,
			query: ajvQuery.compile<{ rid: string; after?: string }>({
				type: 'object',
				properties: { rid: id, after: { ...id, nullable: true } },
				required: ['rid'],
				additionalProperties: false,
			}),
			response: {
				200: ajv.compile<HistoryKeyRecipients>({
					type: 'object',
					properties: {
						users: {
							type: 'array',
							items: {
								type: 'object',
								properties: { _id: id, publicKey, missing: { type: 'array', items: id } },
								required: ['_id', 'publicKey', 'missing'],
								additionalProperties: false,
							},
						},
						next: { ...id, nullable: true },
						success,
					},
					required: ['users', 'success'],
					additionalProperties: false,
				}),
				...errorResponses,
			},
		},
		async function action() {
			const { rid, after } = this.queryParams;
			return API.v1.success(await historyKeyRecipients(this.userId, rid, after));
		},
	)
	.post(
		'e2e.provideHistoryKeys',
		{
			authRequired: true,
			body: ajv.compile<HistoryKeyDelivery>({
				type: 'object',
				properties: {
					rid: id,
					uid: id,
					publicKey,
					keys: {
						type: 'array',
						minItems: 1,
						maxItems: 50,
						items: {
							type: 'object',
							properties: { e2eKeyId: id, E2EKey: { type: 'string', maxLength: 1024 } },
							required: ['e2eKeyId', 'E2EKey'],
							additionalProperties: false,
						},
					},
				},
				required: ['rid', 'uid', 'publicKey', 'keys'],
				additionalProperties: false,
			}),
			response: {
				200: ajv.compile<{ added: number }>({
					type: 'object',
					properties: { added: { type: 'number' }, success },
					required: ['added', 'success'],
					additionalProperties: false,
				}),
				...errorResponses,
			},
		},
		async function action() {
			return API.v1.success({ added: await provideHistoryKeys(this.userId, this.bodyParams) });
		},
	)
	.post(
		'e2e.resolveHistoryFiles',
		{
			authRequired: true,
			body: ajv.compile<{ fileIds: string[]; previous?: PreviousQuote }>({
				type: 'object',
				properties: {
					fileIds: { type: 'array', items: id, minItems: 1, maxItems: 50 },
					previous: {
						type: 'object',
						properties: { messageId: id, nameHash: { type: 'string', pattern: '^[0-9a-f]{64}$' }, size: { type: 'integer', minimum: 0 } },
						required: ['messageId', 'nameHash', 'size'],
						additionalProperties: false,
						nullable: true,
					},
				},
				required: ['fileIds'],
				additionalProperties: false,
			}),
			response: {
				200: ajv.compile<HistoryFileResult>({
					type: 'object',
					properties: { files: { type: 'array', items: { type: 'object' } }, watchRoom: { ...id, nullable: true }, success },
					required: ['files', 'success'],
					additionalProperties: false,
				}),
				...errorResponses,
			},
		},
		async function action() {
			return API.v1.success(await resolveHistoryFiles(this.userId, this.bodyParams.fileIds, this.bodyParams.previous));
		},
	);

export type E2eHistoryEndpoints = ExtractRoutesFromAPI<typeof historyEndpoints>;
