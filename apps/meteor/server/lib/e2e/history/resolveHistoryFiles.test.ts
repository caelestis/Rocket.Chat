import { before, beforeEach, describe, it } from 'node:test';

import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const sandbox = sinon.createSandbox();

const Subscriptions = { findOneByRoomIdAndUserId: sandbox.stub() };
const Uploads = { findHistoryCopiesBySourceIds: sandbox.stub(), findOneById: sandbox.stub() };
const Messages = { findOneById: sandbox.stub() };
const canAccessRoomIdAsync = sandbox.stub();
const { resolveHistoryFiles } = proxyquire.noCallThru().load('./resolveHistoryFiles', {
	'../../authorization/canAccessRoom': { canAccessRoomIdAsync },
	'../../media/file-upload': { FileUpload: { getPath: (path: string) => `/file-upload/${path}` } },
	'../encryptionCandidates': { assertEncryptionIsAvailable: sandbox.stub() },
});
const content = { algorithm: 'rc.v2.aes-sha2', kid: 'history-1', iv: 'iv', ciphertext: 'sealed' };
const file = { _id: 'new', rid: 'source', name: 'hash', historySourceId: 'old', content, userId: 'uploader' };

describe('resolveHistoryFiles', () => {
	before(() => {
		mockModel('Subscriptions', Subscriptions);
		mockModel('Uploads', Uploads);
		mockModel('Messages', Messages);
	});

	beforeEach(() => {
		sandbox.reset();
		Uploads.findHistoryCopiesBySourceIds.returns([file, { ...file, content: undefined }]);
		canAccessRoomIdAsync.resolves(true);
		Subscriptions.findOneByRoomIdAndUserId.resolves({ _id: 'sub' });
	});

	it('only returns the encrypted file reference and checks the source room', async () => {
		expect((await resolveHistoryFiles('reader', ['old'])).files).to.deep.equal([
			{ _id: 'new', sourceId: 'old', rid: 'source', path: '/file-upload/new/hash', content },
		]);
		expect(canAccessRoomIdAsync.calledOnceWithExactly('source', 'reader')).to.be.true;
	});

	it('resolves old copies only with a unique matching file on the original message', async () => {
		const previous = { messageId: 'message', size: 5, nameHash: 'hash' };
		const ref = { _id: 'new', name: 'hash', size: 5 };
		Uploads.findHistoryCopiesBySourceIds.returns([]);
		Uploads.findOneById.withArgs('new').resolves({ ...file, historySourceId: undefined, size: 5 });
		Messages.findOneById.resolves({ rid: 'source', t: 'e2e', files: [ref] });
		expect((await resolveHistoryFiles('reader', ['old'], previous)).files).to.have.length(1);
		Messages.findOneById.resolves({ rid: 'source', t: 'e2e', files: [ref, { ...ref, _id: 'other' }] });
		expect((await resolveHistoryFiles('reader', ['old'], previous)).files).to.deep.equal([]);
		Messages.findOneById.resolves({ rid: 'source', t: 'e2e', files: [ref] });
		Uploads.findOneById.withArgs('new').resolves({ ...file, historySourceId: undefined, size: 5, _hidden: true });
		expect((await resolveHistoryFiles('reader', ['old'], previous)).files).to.deep.equal([]);
	});

	it('only lets readers of a visible original watch for a migration while the quote is open', async () => {
		Uploads.findHistoryCopiesBySourceIds.returns([]);
		Uploads.findOneById.resolves({ rid: 'source' });
		expect(await resolveHistoryFiles('reader', ['old'])).to.deep.equal({ files: [], watchRoom: 'source' });
		canAccessRoomIdAsync.resolves(false);
		expect(await resolveHistoryFiles('reader', ['old'])).to.deep.equal({ files: [] });
		canAccessRoomIdAsync.resolves(true);
		for (const extra of [{ _hidden: true }, { expiresAt: new Date() }, { content }]) {
			Uploads.findOneById.resolves({ rid: 'source', ...extra });
			expect(await resolveHistoryFiles('reader', ['old'])).to.deep.equal({ files: [] });
		}
	});

	it('requires both membership and access to the source room', async () => {
		canAccessRoomIdAsync.resolves(false);
		expect((await resolveHistoryFiles('reader', ['old'])).files).to.deep.equal([]);
		canAccessRoomIdAsync.resolves(true);
		Subscriptions.findOneByRoomIdAndUserId.resolves(null);
		expect((await resolveHistoryFiles('reader', ['old'])).files).to.deep.equal([]);
	});
});
