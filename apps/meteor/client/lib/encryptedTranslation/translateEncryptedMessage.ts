import type { IMessage } from '@rocket.chat/core-typings';
import { isE2EEMessage, isQuoteAttachment } from '@rocket.chat/core-typings';

import { useEncryptedTranslationsStore } from './translationsStore';
import { t } from '../../../lib/i18n';
import { sdk } from '../SDKClient';
import { AutoTranslate } from '../autotranslate';

const PART_SEPARATOR = '\n\n';

/** What the endpoint accepts as a name to keep untranslated. */
const SAFE_NAME = /^[^\s()[\]{}|\\^$*+?]+$/;

const isText = (part: unknown): part is string => typeof part === 'string' && part.trim().length > 0;

/** The text of a message its reader can see: the body and the captions of its files. Quotes belong to other messages. */
export const translatableParts = (message: Pick<IMessage, 'msg' | 'attachments'>): string[] => {
	const captions = (Array.isArray(message.attachments) ? message.attachments : [])
		.filter((attachment) => attachment && typeof attachment === 'object' && !isQuoteAttachment(attachment))
		.map((attachment) => attachment.description);

	return [message.msg, ...captions].filter(isText);
};

export const translationSourceOf = (message: Pick<IMessage, 'msg' | 'attachments'>): string =>
	translatableParts(message).join(PART_SEPARATOR);

/** Only a message this browser has decrypted and that says something can be translated here. */
export const canTranslateEncryptedMessage = (message: IMessage): boolean =>
	isE2EEMessage(message) && message.e2e === 'done' && translatableParts(message).length > 0;

const normalized = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase();

let queue: Promise<unknown> = Promise.resolve();

/**
 * Translates a decrypted message for the person reading it and keeps the result in this
 * browser. The plain text leaves the browser only towards the workspace's own endpoint,
 * which passes it to the translation provider; requests go out one at a time.
 */
export const translateEncryptedMessage = (message: IMessage, { auto = false }: { auto?: boolean } = {}): Promise<void> => {
	const { set, byMessage } = useEncryptedTranslationsStore.getState();
	const parts = translatableParts(message);
	const source = parts.join(PART_SEPARATOR);

	if (!canTranslateEncryptedMessage(message)) {
		return Promise.reject(new Error(t('Encrypted_translation_failed')));
	}

	const current = byMessage[message._id];
	if (current?.status === 'pending' && current.source === source) {
		return Promise.resolve();
	}

	set(message._id, { status: 'pending', source, auto });

	const run = async (): Promise<void> => {
		const language = AutoTranslate.getLanguage(message.rid);

		try {
			const { translations } = await sdk.rest.post('/v1/autotranslate.translateText', {
				texts: parts,
				targetLanguage: language,
				mentions: (message.mentions ?? []).map(({ username }) => username).filter((name): name is string => !!name && SAFE_NAME.test(name)),
				channels: (message.channels ?? []).map(({ name }) => name).filter((name): name is string => !!name && SAFE_NAME.test(name)),
			});
			const text = translations.join(PART_SEPARATOR);

			set(message._id, { status: 'done', source, auto, language, text, unchanged: normalized(text) === normalized(source) });
		} catch (error) {
			const reason = error instanceof Error ? error.message : (error as { error?: string } | undefined)?.error;
			set(message._id, { status: 'error', source, auto, error: reason || t('Encrypted_translation_failed') });
		}
	};

	const settled = queue.then(run, run);
	queue = settled;
	return settled;
};
