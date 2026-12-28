import {
	ajv,
	validateBadRequestErrorResponse,
	validateForbiddenErrorResponse,
	validateUnauthorizedErrorResponse,
} from '@rocket.chat/rest-typings';

import { translateText } from '../../lib/autotranslate/translateText';
import { settings } from '../../settings';
import type { ExtractRoutesFromAPI } from '../ApiClass';
import { API } from '../api';

type TranslateTextBody = {
	texts: string[];
	targetLanguage: string;
	mentions?: string[];
	channels?: string[];
};

/** Names are matched inside the text as written, so they may hold nothing a pattern would read as syntax. */
const nameList = {
	type: 'array',
	maxItems: 50,
	items: { type: 'string', minLength: 1, maxLength: 200, pattern: '^[^\\s()\\[\\]{}|\\\\^$*+?]+$' },
} as const;

/**
 * Translates text a client has decrypted on its own, for the reader who asked. An
 * encrypted message never reaches the server in the clear otherwise, so this is the one
 * place its text passes through, and it is switched on separately from auto-translate.
 */
const autotranslateTranslateTextEndpoints = API.v1.post(
	'autotranslate.translateText',
	{
		authRequired: true,
		permissionsRequired: ['auto-translate'],
		rateLimiterOptions: {
			numRequestsAllowed: 120,
			intervalTimeInMS: 60000,
		},
		body: ajv.compile<TranslateTextBody>({
			type: 'object',
			properties: {
				texts: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'string', minLength: 1, maxLength: 10000 } },
				targetLanguage: { type: 'string', minLength: 2, maxLength: 12, pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$' },
				mentions: nameList,
				channels: nameList,
			},
			required: ['texts', 'targetLanguage'],
			additionalProperties: false,
		}),
		response: {
			200: ajv.compile<{ translations: string[] }>({
				type: 'object',
				properties: {
					translations: { type: 'array', items: { type: 'string' } },
					success: { type: 'boolean', enum: [true] },
				},
				required: ['translations', 'success'],
				additionalProperties: false,
			}),
			400: validateBadRequestErrorResponse,
			401: validateUnauthorizedErrorResponse,
			403: validateForbiddenErrorResponse,
		},
	},
	async function action() {
		if (!settings.get<boolean>('AutoTranslate_Enabled') || !settings.get<boolean>('AutoTranslate_E2EE_Enabled')) {
			return API.v1.failure('Translation of encrypted messages is disabled.');
		}

		const { texts, targetLanguage, mentions, channels } = this.bodyParams;

		const translations = await Promise.all(texts.map((text) => translateText({ text, mentions, channels }, targetLanguage)));

		return API.v1.success({ translations });
	},
);

export type AutotranslateTranslateTextEndpoints = ExtractRoutesFromAPI<typeof autotranslateTranslateTextEndpoints>;

declare module '@rocket.chat/rest-typings' {
	interface Endpoints extends AutotranslateTranslateTextEndpoints {}
}
