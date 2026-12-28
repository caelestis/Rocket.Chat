import type { IMessage } from '@rocket.chat/core-typings';

import { canTranslateEncryptedMessage, translatableParts, translateEncryptedMessage } from './translateEncryptedMessage';
import { useEncryptedTranslationsStore } from './translationsStore';

const post = jest.fn();

jest.mock('../../../lib/i18n', () => ({ t: (key: string) => key }));
jest.mock('../SDKClient', () => ({ sdk: { rest: { post: (...args: unknown[]) => post(...args) } } }));
jest.mock('../autotranslate', () => ({ AutoTranslate: { getLanguage: () => 'ru' } }));

const encrypted = (overrides: Partial<IMessage> = {}) =>
	({
		_id: 'm1',
		rid: 'r1',
		t: 'e2e',
		e2e: 'done',
		msg: 'hello @ana',
		mentions: [{ _id: 'u1', username: 'ana' }],
		...overrides,
	}) as IMessage;

describe('translatableParts', () => {
	it('takes the body and the captions of files, leaving quotes out', () => {
		const message = encrypted({
			attachments: [
				{ title: 'report.pdf', description: 'the report' },
				{ text: 'a quoted message', message_link: 'http://x/y?msg=1', author_name: 'bob' },
			] as IMessage['attachments'],
		});

		expect(translatableParts(message)).toEqual(['hello @ana', 'the report']);
	});

	it('survives attachments that are not what they should be', () => {
		expect(translatableParts({ msg: '  ', attachments: [null, 'x'] as unknown as IMessage['attachments'] })).toEqual([]);
	});
});

describe('canTranslateEncryptedMessage', () => {
	it('needs a decrypted encrypted message with text', () => {
		expect(canTranslateEncryptedMessage(encrypted())).toBe(true);
		expect(canTranslateEncryptedMessage(encrypted({ e2e: 'pending' }))).toBe(false);
		expect(canTranslateEncryptedMessage(encrypted({ t: undefined }))).toBe(false);
		expect(canTranslateEncryptedMessage(encrypted({ msg: '' }))).toBe(false);
	});
});

describe('translateEncryptedMessage', () => {
	beforeEach(() => {
		post.mockReset();
		useEncryptedTranslationsStore.setState({ byMessage: {} });
	});

	it('sends the decrypted text with what must stay as written and keeps the answer in memory', async () => {
		post.mockResolvedValue({ translations: ['привет @ana'] });

		await translateEncryptedMessage(encrypted());

		expect(post).toHaveBeenCalledWith('/v1/autotranslate.translateText', {
			texts: ['hello @ana'],
			targetLanguage: 'ru',
			mentions: ['ana'],
			channels: [],
		});
		expect(useEncryptedTranslationsStore.getState().byMessage.m1).toEqual({
			status: 'done',
			source: 'hello @ana',
			auto: false,
			language: 'ru',
			text: 'привет @ana',
			unchanged: false,
		});
	});

	it('notices text that is already in the reader language', async () => {
		post.mockResolvedValue({ translations: ['Hello  @ana'] });

		await translateEncryptedMessage(encrypted());

		expect(useEncryptedTranslationsStore.getState().byMessage.m1).toMatchObject({ status: 'done', unchanged: true });
	});

	it('keeps the failure for the reader to see', async () => {
		post.mockRejectedValue({ error: 'Translation of encrypted messages is disabled.' });

		await translateEncryptedMessage(encrypted());

		expect(useEncryptedTranslationsStore.getState().byMessage.m1).toEqual({
			status: 'error',
			source: 'hello @ana',
			auto: false,
			error: 'Translation of encrypted messages is disabled.',
		});
	});

	it('asks once for a message that is already being translated', async () => {
		post.mockResolvedValue({ translations: ['привет @ana'] });

		await Promise.all([translateEncryptedMessage(encrypted(), { auto: true }), translateEncryptedMessage(encrypted(), { auto: true })]);

		expect(post).toHaveBeenCalledTimes(1);
	});

	it('refuses a message it cannot read', async () => {
		await expect(translateEncryptedMessage(encrypted({ e2e: 'pending' }))).rejects.toThrow('Encrypted_translation_failed');
		expect(post).not.toHaveBeenCalled();
	});
});
