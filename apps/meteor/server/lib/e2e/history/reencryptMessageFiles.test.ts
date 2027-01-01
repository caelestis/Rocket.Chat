import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { before, beforeEach, describe, it } from 'node:test';

import { Base64 } from '@rocket.chat/base64';
import type { MessageAttachment } from '@rocket.chat/core-typings';
import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

import { generateHistoryKey } from './historyKey';
import type { HistoryKey } from './historyKey';

const sandbox = sinon.createSandbox();

const Uploads = {
	findOneById: sandbox.stub(),
	findByIds: sandbox.stub(),
	findReplacingAFileByRoomId: sandbox.stub(),
	unsetReplacesFileIdsById: sandbox.stub(),
	setUploadedAtById: sandbox.stub(),
};
const Messages = { getMessageByFileId: sandbox.stub(), unsetFilesOfRemovedByFileIds: sandbox.stub() };

/** What the file store holds, by file id. An `Error` stands for a file the store fails to hand over. */
let held = new Map<string, Buffer | Error>();

const temporaryFiles = mkdtempSync(join(tmpdir(), 'history-files-'));

const store = { _doInsert: sandbox.stub(), deleteById: sandbox.stub() };
const FileUpload = {
	getStore: sandbox.stub(),
	getStoreByName: () => ({
		store: {
			getReadStream: async (id: string) => {
				const bytes = held.get(id);
				if (!bytes || bytes instanceof Error) {
					throw bytes ?? new Error('FileNotFound');
				}
				return Readable.from([bytes]);
			},
		},
	}),
	getPath: (path: string) => `/file-upload/${path}`,
};

const storedFile = proxyquire.noCallThru().load('./storedFile', { '../../media/file-upload': { FileUpload } });

const { reencryptMessageFiles, removeReplacedFiles, finishInterruptedFileReplacements } = proxyquire
	.noCallThru()
	.load('./reencryptMessageFiles', {
		'./storedFile': storedFile,
		'../../media/file-upload': { FileUpload },
		'../../../ufs': { UploadFS: { getTempFilePath: (id: string) => join(temporaryFiles, id) } },
	});

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

const stored = (uploads: Record<string, unknown>[]) => {
	const byId = new Map(uploads.map((upload) => [upload._id, upload]));
	Uploads.findOneById.callsFake(async (id: string) => byId.get(id) ?? null);
	Uploads.findByIds.callsFake((ids: string[]) => ({ toArray: async () => ids.map((id) => byId.get(id)).filter(Boolean) }));
};

/** What a web client does to open an encrypted attachment. */
const openLikeClient = async ({ key, iv }: { key: JsonWebKey; iv: string }, data: Buffer) => {
	const cryptoKey = await crypto.subtle.importKey('jwk', key, { name: 'AES-CTR' }, false, ['decrypt']);
	return Buffer.from(
		await crypto.subtle.decrypt({ name: 'AES-CTR', counter: Base64.decode(iv), length: 64 }, cryptoKey, new Uint8Array(data)),
	);
};

const failureOf = async (attempt: Promise<unknown>): Promise<Error | undefined> => {
	try {
		await attempt;
		return undefined;
	} catch (error) {
		return error as Error;
	}
};

const photo = {
	_id: 'photo',
	name: 'cat.png',
	type: 'image/png',
	size: 4,
	rid: 'r1',
	userId: 'alice',
	store: 'GridFS:Uploads',
	uploadedAt: new Date(5),
};
const photoOnMessage = [
	{ _id: 'photo', name: 'cat.png', type: 'image/png', size: 4, format: 'png', typeGroup: 'image' },
	{ _id: 'thumb', name: 'thumb-cat.png', type: 'image/png', size: 1, format: 'png', typeGroup: 'thumb' },
];
/** How messages listed an image and its thumbnail before either was marked as such. */
const photoOnOldMessage = photoOnMessage.map(({ typeGroup: _later, ...file }) => file);

describe('reencryptMessageFiles', () => {
	let historyKey: HistoryKey;

	before(async () => {
		mockModel('Uploads', Uploads);
		mockModel('Messages', Messages);
		historyKey = await generateHistoryKey();
	});

	beforeEach(() => {
		sandbox.reset();
		held = new Map([['photo', Buffer.from('meow')]]);
		FileUpload.getStore.returns(store);
		store._doInsert.callsFake(async (details: Record<string, unknown>, path: string) => {
			const _id = `copy${store._doInsert.callCount}`;
			held.set(_id, await readFile(path));
			return { _id, store: 'GridFS:Uploads', ...details };
		});
		Messages.getMessageByFileId.resolves(null);
		stored([photo, { _id: 'thumb', originalFileId: 'photo', typeGroup: 'thumb', rid: 'r1' }]);
	});

	it('stores a file again as ciphertext that shows nothing of the original and remembers what it replaces', async () => {
		const outcome = await reencryptMessageFiles({ rid: 'r1', files: photoOnMessage }, historyKey, new Map());

		const [details] = store._doInsert.firstCall.args;
		expect(details).to.include({
			name: sha256('cat.png'),
			size: 4,
			type: 'application/octet-stream',
			typeGroup: 'application',
			rid: 'r1',
			userId: 'alice',
		});
		expect(details).to.not.have.property('_hidden');
		expect(details.replacesFileIds).to.deep.equal(['photo', 'thumb']);
		expect(details.content).to.include({ algorithm: 'rc.v2.aes-sha2', kid: historyKey.kid });

		const kept = held.get('copy1') as Buffer;
		expect(kept.equals(Buffer.from('meow'))).to.be.false;
		expect((await openLikeClient(outcome.reencrypted[0].encryption, kept)).toString()).to.equal('meow');

		expect(outcome.created).to.have.length(1);
		expect(outcome.reencrypted[0]).to.deep.include({
			replaces: 'photo',
			path: `/file-upload/copy1/${sha256('cat.png')}`,
			original: { name: 'cat.png', type: 'image/png', size: 4, format: '' },
			sha256: sha256('meow'),
		});
		expect(outcome.reencrypted[0].stored).to.include({ _id: 'copy1', name: sha256('cat.png'), typeGroup: 'application' });
		expect(outcome.removedFileIds).to.deep.equal(['thumb']);
		expect(outcome.skipped).to.equal(0);
		expect(Uploads.setUploadedAtById.calledOnceWith('copy1', new Date(5))).to.be.true;
		expect(readdirSync(temporaryFiles)).to.deep.equal([]);
	});

	it('uses the copy an earlier message of the room already made', async () => {
		const known = new Map();
		const first = await reencryptMessageFiles({ rid: 'r1', files: photoOnMessage }, historyKey, known);
		const second = await reencryptMessageFiles({ rid: 'r1', files: photoOnMessage }, historyKey, known);

		expect(store._doInsert.calledOnce).to.be.true;
		expect(second.reencrypted).to.deep.equal(first.reencrypted);
		expect(second.created).to.deep.equal([]);
		expect(second.removedFileIds).to.deep.equal(['thumb']);
	});

	it('keeps hidden the copy of a file that was hidden with its deleted message', async () => {
		stored([{ ...photo, _hidden: true }]);

		await reencryptMessageFiles({ rid: 'r1', files: [photoOnMessage[0]] }, historyKey, new Map());

		expect(store._doInsert.firstCall.args[0]).to.include({ _hidden: true });
	});

	it('takes the file of a message from before messages listed their files', async () => {
		stored([photo]);

		const outcome = await reencryptMessageFiles({ rid: 'r1', file: photoOnOldMessage[0] }, historyKey, new Map());

		expect(outcome.created).to.have.length(1);
		expect(outcome.reencrypted[0].replaces).to.equal('photo');
	});

	it('gives an old thumbnail that does not name its original to the only file of the message', async () => {
		stored([photo, { _id: 'thumb', rid: 'r1' }]);

		const outcome = await reencryptMessageFiles({ rid: 'r1', files: photoOnMessage }, historyKey, new Map());

		expect(store._doInsert.firstCall.args[0].replacesFileIds).to.deep.equal(['photo', 'thumb']);
		expect(outcome.removedFileIds).to.deep.equal(['thumb']);
	});

	it('knows a thumbnail that only its own record marks as one', async () => {
		held.set('thumb', Buffer.from('m'));

		const outcome = await reencryptMessageFiles({ rid: 'r1', files: photoOnOldMessage }, historyKey, new Map());

		expect(store._doInsert.calledOnce).to.be.true;
		expect(store._doInsert.firstCall.args[0].replacesFileIds).to.deep.equal(['photo', 'thumb']);
		expect(outcome.removedFileIds).to.deep.equal(['thumb']);
		expect(outcome.skipped).to.equal(0);
	});

	it('knows a thumbnail nothing marks, by the attachment that shows it as the preview of the file', async () => {
		held.set('thumb', Buffer.from('m'));
		stored([photo, { _id: 'thumb', name: 'thumb-cat.png', type: 'image/png', size: 1, rid: 'r1', store: 'GridFS:Uploads' }]);
		const attachments = [
			{ title: 'cat.png', title_link: '/file-upload/photo/cat.png', image_url: '/file-upload/thumb/cat.png' },
		] as MessageAttachment[];

		const outcome = await reencryptMessageFiles({ rid: 'r1', files: photoOnOldMessage, attachments }, historyKey, new Map());

		expect(store._doInsert.calledOnce).to.be.true;
		expect(store._doInsert.firstCall.args[0].replacesFileIds).to.deep.equal(['photo', 'thumb']);
		expect(outcome.removedFileIds).to.deep.equal(['thumb']);
	});

	it('does not take an image shown at full size for a thumbnail of itself', async () => {
		stored([photo]);
		const attachments = [
			{ title: 'cat.png', title_link: '/file-upload/photo/cat.png', image_url: '/file-upload/photo/cat.png' },
		] as MessageAttachment[];

		const outcome = await reencryptMessageFiles({ rid: 'r1', files: [photoOnOldMessage[0]], attachments }, historyKey, new Map());

		expect(outcome.created).to.have.length(1);
		expect(outcome.removedFileIds).to.deep.equal([]);
	});

	it('leaves alone, and counts, a file that is gone or belongs to another room', async () => {
		stored([{ _id: 'elsewhere', name: 'a', size: 1, rid: 'other-room', store: 'GridFS:Uploads' }]);
		const file = (_id: string) => ({ _id, name: _id, type: 'text/plain', size: 1, format: '' });

		const outcome = await reencryptMessageFiles({ rid: 'r1', files: [file('missing'), file('elsewhere')] }, historyKey, new Map());

		expect(outcome).to.deep.equal({ reencrypted: [], created: [], removedFileIds: [], skipped: 2 });
		expect(store._doInsert.called).to.be.false;
	});

	it('fails, storing nothing, when the store does not hand the file over', async () => {
		held.set('photo', new Error('storage is away'));

		const error = await failureOf(reencryptMessageFiles({ rid: 'r1', files: photoOnMessage }, historyKey, new Map()));

		expect(error).to.be.instanceOf(Error).with.property('message', 'storage is away');
		expect(store._doInsert.called).to.be.false;
		expect(readdirSync(temporaryFiles)).to.deep.equal([]);
	});

	it('fails, storing nothing, when the store hands over another number of bytes than the file was uploaded with', async () => {
		held.set('photo', Buffer.from('meo'));

		const known = new Map();
		const error = await failureOf(reencryptMessageFiles({ rid: 'r1', files: photoOnMessage }, historyKey, known));

		expect(error).to.be.instanceOf(Error).with.property('message').that.includes('photo');
		expect(store._doInsert.called).to.be.false;
		expect(known.size).to.equal(0);
		expect(readdirSync(temporaryFiles)).to.deep.equal([]);
	});

	it('fails, and discards the copy, when the store did not keep the copy whole', async () => {
		store._doInsert.callsFake(async (details: Record<string, unknown>, path: string) => {
			held.set('copy1', (await readFile(path)).subarray(0, 2));
			return { _id: 'copy1', store: 'GridFS:Uploads', ...details };
		});

		const known = new Map();
		const error = await failureOf(reencryptMessageFiles({ rid: 'r1', files: photoOnMessage }, historyKey, known));

		expect(error).to.be.instanceOf(Error).with.property('message').that.includes('photo');
		expect(store.deleteById.calledOnceWith('copy1')).to.be.true;
		expect(known.size).to.equal(0);
	});

	it('fails, and discards the copy, when the store kept other bytes of the same length', async () => {
		store._doInsert.callsFake(async (details: Record<string, unknown>) => {
			held.set('copy1', Buffer.from('zzzz'));
			return { _id: 'copy1', store: 'GridFS:Uploads', ...details };
		});

		const error = await failureOf(reencryptMessageFiles({ rid: 'r1', files: photoOnMessage }, historyKey, new Map()));

		expect(error).to.be.instanceOf(Error);
		expect(store.deleteById.calledOnceWith('copy1')).to.be.true;
	});

	it('does not touch a file a client already encrypted', async () => {
		stored([{ _id: 'sealed', rid: 'r1', content: { algorithm: 'rc.v2.aes-sha2', ciphertext: 'x' } }]);

		const outcome = await reencryptMessageFiles(
			{ rid: 'r1', files: [{ _id: 'sealed', name: 'n', type: 't', size: 1, format: '' }] },
			historyKey,
			new Map(),
		);

		expect(outcome).to.deep.equal({ reencrypted: [], created: [], removedFileIds: [], skipped: 0 });
	});
});

describe('removeReplacedFiles', () => {
	before(() => {
		mockModel('Uploads', Uploads);
		mockModel('Messages', Messages);
	});

	beforeEach(() => {
		sandbox.reset();
		FileUpload.getStore.returns(store);
		Messages.getMessageByFileId.resolves(null);
	});

	it('removes the original and its thumbnails once no message points at them', async () => {
		stored([{ _id: 'copy', replacesFileIds: ['photo', 'thumb'] }]);

		await removeReplacedFiles('copy', async () => undefined);

		expect(store.deleteById.args).to.deep.equal([['photo'], ['thumb']]);
		expect(Uploads.unsetReplacesFileIdsById.calledOnceWith('copy')).to.be.true;
	});

	it('makes the removed messages forget the files first, so that what is left of a deleted message holds no file back', async () => {
		stored([{ _id: 'copy', replacesFileIds: ['photo', 'thumb'] }]);

		await removeReplacedFiles('copy', async () => undefined);

		expect(Messages.unsetFilesOfRemovedByFileIds.calledOnceWith(['photo', 'thumb'])).to.be.true;
		expect(Messages.unsetFilesOfRemovedByFileIds.calledBefore(Messages.getMessageByFileId)).to.be.true;
	});

	it('keeps a file another message still points at, and keeps remembering it', async () => {
		stored([{ _id: 'copy', replacesFileIds: ['photo', 'thumb'] }]);
		Messages.getMessageByFileId.callsFake(async (id: string) => (id === 'photo' ? { _id: 'not-yet-encrypted' } : null));

		await removeReplacedFiles('copy', async () => undefined);

		expect(store.deleteById.args).to.deep.equal([['thumb']]);
		expect(Uploads.unsetReplacesFileIdsById.called).to.be.false;
	});

	it('has nothing to do for a copy that replaced everything already', async () => {
		stored([{ _id: 'copy' }]);

		await removeReplacedFiles('copy', async () => undefined);

		expect(store.deleteById.called).to.be.false;
		expect(Messages.unsetFilesOfRemovedByFileIds.called).to.be.false;
	});
});

describe('finishInterruptedFileReplacements', () => {
	before(() => {
		mockModel('Uploads', Uploads);
		mockModel('Messages', Messages);
	});

	beforeEach(() => {
		sandbox.reset();
		FileUpload.getStore.returns(store);
	});

	it('does not discard an apparently unused copy after losing the run', async () => {
		Uploads.findReplacingAFileByRoomId.returns({ toArray: async () => [{ _id: 'copy' }] });
		Messages.getMessageByFileId.resolves(null);
		await expect(finishInterruptedFileReplacements('r1', sandbox.stub().rejects(new Error('stale')))).to.be.rejectedWith('stale');
		expect(store.deleteById.called).to.be.false;
	});

	it('removes the leftovers of a run that died: unused copies, and originals whose copy is in use', async () => {
		stored([
			{ _id: 'used', replacesFileIds: ['old1'] },
			{ _id: 'unused', replacesFileIds: ['old2'] },
		]);
		Uploads.findReplacingAFileByRoomId.returns({ toArray: async () => [{ _id: 'used' }, { _id: 'unused' }] });
		Messages.getMessageByFileId.callsFake(async (id: string) => (id === 'used' || id === 'old2' ? { _id: 'm' } : null));

		await finishInterruptedFileReplacements('r1', async () => undefined);

		expect(Uploads.findReplacingAFileByRoomId.firstCall.args[0]).to.equal('r1');
		expect(store.deleteById.args).to.deep.equal([['old1'], ['unused']]);
		expect(Uploads.unsetReplacesFileIdsById.calledOnceWith('used')).to.be.true;
	});
});
