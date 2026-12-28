import { beforeEach, describe, it } from 'node:test';

import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const getActiveProvider = sinon.stub();

const { translateText } = proxyquire.noCallThru().load('./translateText', {
	'./autotranslate': { TranslationProviderRegistry: { getActiveProvider } },
});

const provider = {
	tokenize: sinon.stub(),
	_translateMessage: sinon.stub(),
};

describe('translateText', () => {
	beforeEach(() => {
		getActiveProvider.reset();
		getActiveProvider.returns(provider);
		provider.tokenize.reset();
		provider.tokenize.callsFake((message: unknown) => message);
		provider._translateMessage.reset();
		provider._translateMessage.resolves({ ru: 'привет' });
	});

	it('hands the text and what must stay untranslated to the active provider', async () => {
		const translated = await translateText({ text: 'hello @ana in #general', mentions: ['ana'], channels: ['general'] }, 'ru');

		expect(translated).to.equal('привет');
		const [draft, languages] = provider._translateMessage.firstCall.args;
		expect(draft.msg).to.equal('hello @ana in #general');
		expect(draft.mentions).to.deep.equal([{ username: 'ana' }]);
		expect(draft.channels).to.deep.equal([{ name: 'general' }]);
		expect(languages).to.deep.equal(['ru']);
	});

	it('returns the translation even when the provider answers under a shortened language code', async () => {
		provider._translateMessage.resolves({ pt: 'olá' });

		expect(await translateText({ text: 'hello' }, 'pt-BR')).to.equal('olá');
	});

	it('fails when no provider is active', async () => {
		getActiveProvider.returns(null);

		await expect(translateText({ text: 'hello' }, 'ru')).to.be.rejected.and.eventually.have.property(
			'error',
			'error-autotranslate-disabled',
		);
	});

	it('fails when the provider returns nothing', async () => {
		provider._translateMessage.resolves({});

		await expect(translateText({ text: 'hello' }, 'ru')).to.be.rejected.and.eventually.have.property('error', 'error-translation-failed');
	});
});
