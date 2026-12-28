import { ClientSafeError } from '@rocket.chat/core-services';
import type { IMessage } from '@rocket.chat/core-typings';
import { escapeHTML } from '@rocket.chat/tools';

import { TranslationProviderRegistry } from './autotranslate';

export type TranslatableText = {
	text: string;
	/** Usernames mentioned in the text, kept as written. */
	mentions?: string[];
	/** Channel names mentioned in the text, kept as written. */
	channels?: string[];
};

/**
 * Translates text the server does not hold, such as a message its reader has just
 * decrypted, through the active provider. Emoji, code, links and mentions come back as
 * they were written. The text and its translation are neither stored nor logged.
 */
export const translateText = async ({ text, mentions = [], channels = [] }: TranslatableText, targetLanguage: string): Promise<string> => {
	const provider = TranslationProviderRegistry.getActiveProvider();
	if (!provider) {
		throw new ClientSafeError('error-autotranslate-disabled', 'Auto-translate is disabled');
	}

	const draft = {
		msg: text,
		html: escapeHTML(text),
		tokens: [],
		mentions: mentions.map((username) => ({ username })),
		channels: channels.map((name) => ({ name })),
	} as unknown as IMessage;

	const translations = await provider._translateMessage(provider.tokenize(draft), [targetLanguage]);
	const [translated] = Object.values(translations);

	if (typeof translated !== 'string') {
		throw new ClientSafeError('error-translation-failed', 'The translation provider returned no text');
	}

	return translated;
};
