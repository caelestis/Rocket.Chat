import { before, beforeEach, describe, it } from 'node:test';

import type { IMessage } from '@rocket.chat/core-typings';
import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import EJSON from 'ejson';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

import { Binary } from '../../../../client/lib/e2ee/binary';
import { decodeEncryptedContent } from '../../../../client/lib/e2ee/content';
import * as Aes from '../../../../client/lib/e2ee/crypto/aes';
import * as Rsa from '../../../../client/lib/e2ee/crypto/rsa';
import { PrefixedBase64 } from '../../../../client/lib/e2ee/prefixed';

const Rooms = { findOneById: sinon.stub(), resetLastMessageById: sinon.stub() };
const Subscriptions = { findByRoomId: sinon.stub(), addOldRoomKeyByRoomIdAndUserId: sinon.stub() };
const Users = { findByIdsWithPublicE2EKey: sinon.stub() };
const E2EHistoryEncryptions = { setProgressByRoomId: sinon.stub(), finishByRoomId: sinon.stub() };
const Messages = {
	findOneById: sinon.stub(),
	countPlaintextHistoryByRoomId: sinon.stub(),
	findPlaintextHistoryByRoomId: sinon.stub(),
	setEncryptedHistoryContentById: sinon.stub(),
	setEncryptedPinNoticeById: sinon.stub(),
	getLastVisibleUserMessageSentByRoomId: sinon.stub(),
};

const files = {
	reencryptMessageFiles: sinon.stub(),
	removeReplacedFiles: sinon.stub(),
	discardEncryptedCopy: sinon.stub(),
	finishInterruptedFileReplacements: sinon.stub(),
};
const settingsGet = sinon.stub();
const notifyOnSubscriptionChanged = sinon.stub();
const notifyOnRoomChangedById = sinon.stub();
const broadcast = sinon.stub();

const { encryptRoomHistory } = proxyquire.noCallThru().load('./encryptRoomHistory', {
	'@rocket.chat/core-services': { api: { broadcast } },
	'./reencryptMessageFiles': files,
	'../../../settings': { settings: { get: settingsGet } },
	'../../logger/system': { SystemLogger: { error: sinon.stub() } },
	'../../notifyListener': { notifyOnSubscriptionChanged, notifyOnRoomChangedById },
});

const message = (extra: Partial<IMessage>): IMessage =>
	({ rid: 'r1', msg: '', ts: new Date(0), _updatedAt: new Date(0), u: { _id: 'alice', username: 'alice' }, ...extra }) as IMessage;

/** The messages the room stores in the clear. One leaves when the model is told to store its encrypted form. */
let inTheClear: IMessage[] = [];

const noFiles = { reencrypted: [], created: [], removedFileIds: [], skipped: 0 };

const copyOf = (replaces: string, id: string) => ({
	replaces,
	stored: { _id: id, name: 'hash', type: 'application/octet-stream', size: 3, format: '', typeGroup: 'application' },
	path: `/file-upload/${id}/hash`,
	original: { name: 'a.txt', type: 'text/plain', size: 3, format: '' },
	encryption: { key: { kty: 'oct', k: 'k' }, iv: 'iv' },
	sha256: 'sha',
});

/** Reads a message back the way a web client of the member does. */
const readAsMember = async (privateKey: Rsa.PrivateKey, content: Parameters<typeof decodeEncryptedContent>[0]) => {
	const [, wrappedKey] = Subscriptions.addOldRoomKeyByRoomIdAndUserId.firstCall.args;
	const [kid, bytes] = PrefixedBase64.decode(Subscriptions.addOldRoomKeyByRoomIdAndUserId.firstCall.args[2].E2EKey);
	const key = await Aes.importKey(JSON.parse(Binary.encode((await Rsa.decrypt(privateKey, bytes)).buffer)));
	const { iv, ciphertext } = decodeEncryptedContent(content);

	return { kid, wrappedFor: wrappedKey, payload: EJSON.parse(await Aes.decrypt(key, { iv, ciphertext })) };
};

describe('encryptRoomHistory', () => {
	let alice: { privateKey: Rsa.PrivateKey; publicKey: string };

	before(async () => {
		mockModel('Rooms', Rooms);
		mockModel('Subscriptions', Subscriptions);
		mockModel('Users', Users);
		mockModel('Messages', Messages);
		mockModel('E2EHistoryEncryptions', E2EHistoryEncryptions);

		const pair = await Rsa.generate();
		alice = { privateKey: pair.privateKey, publicKey: JSON.stringify(await Rsa.exportPublicKey(pair.publicKey)) };
	});

	beforeEach(() => {
		sinon.reset();
		inTheClear = [];

		settingsGet.callsFake((key: string) => (key === 'Site_Url' ? 'https://chat.example' : true));
		Rooms.findOneById.resolves({ _id: 'r1', encrypted: true });
		Subscriptions.findByRoomId.returns({ toArray: async () => [{ u: { _id: 'alice' } }, { u: { _id: 'bob' } }] });
		Users.findByIdsWithPublicE2EKey.callsFake(() => [{ _id: 'alice', e2e: { public_key: alice.publicKey } }]);
		Subscriptions.addOldRoomKeyByRoomIdAndUserId.callsFake(async (rid: string, uid: string) => ({ _id: `${rid}-${uid}` }));

		Messages.countPlaintextHistoryByRoomId.callsFake(async () => inTheClear.length);
		Messages.findPlaintextHistoryByRoomId.callsFake(
			(_rid: string, from?: { ts: Date; excludedIds: string[] }, { limit }: { limit: number } = { limit: 100 }) => ({
				toArray: async () =>
					inTheClear
						.filter(({ _id, ts }) => !from || (ts >= from.ts && !from.excludedIds.includes(_id)))
						.sort((a, b) => a.ts.getTime() - b.ts.getTime())
						.slice(0, limit),
			}),
		);
		const leaveTheClear = async (id: string) => {
			inTheClear = inTheClear.filter(({ _id }) => _id !== id);
			return { modifiedCount: 1 };
		};
		Messages.setEncryptedHistoryContentById.callsFake(leaveTheClear);
		Messages.setEncryptedPinNoticeById.callsFake(leaveTheClear);
		Messages.getLastVisibleUserMessageSentByRoomId.resolves({ _id: 'm2', t: 'e2e' });
		Messages.findOneById.resolves(null);

		files.reencryptMessageFiles.resolves(noFiles);
	});

	it('refuses a room that is not encrypted', async () => {
		Rooms.findOneById.resolves({ _id: 'r1', encrypted: false });
		inTheClear = [message({ _id: 'm1', msg: 'hello' })];

		let error: unknown;
		await encryptRoomHistory('r1').catch((e: unknown) => {
			error = e;
		});

		expect(error).to.be.instanceOf(Error);
		expect(Messages.setEncryptedHistoryContentById.called).to.be.false;
		expect(Subscriptions.addOldRoomKeyByRoomIdAndUserId.called).to.be.false;
	});

	it('finishes at once, making no key, when the room stores nothing in the clear', async () => {
		await encryptRoomHistory('r1');

		expect(Subscriptions.addOldRoomKeyByRoomIdAndUserId.called).to.be.false;
		expect(E2EHistoryEncryptions.setProgressByRoomId.calledWith('r1', { status: 'running', total: 0 })).to.be.true;
		expect(E2EHistoryEncryptions.finishByRoomId.calledOnceWith('r1', 'done')).to.be.true;
	});

	it('gives the key to the members who own a key pair before it changes any message', async () => {
		inTheClear = [message({ _id: 'm1', msg: 'hello' })];

		await encryptRoomHistory('r1');

		expect(Subscriptions.addOldRoomKeyByRoomIdAndUserId.calledOnce).to.be.true;
		expect(Subscriptions.addOldRoomKeyByRoomIdAndUserId.firstCall.args.slice(0, 2)).to.deep.equal(['r1', 'alice']);
		expect(Subscriptions.addOldRoomKeyByRoomIdAndUserId.calledBefore(Messages.setEncryptedHistoryContentById)).to.be.true;
		expect(notifyOnSubscriptionChanged.calledOnceWith({ _id: 'r1-alice' })).to.be.true;
		expect(E2EHistoryEncryptions.setProgressByRoomId.calledWith('r1', { recipients: 1 })).to.be.true;
	});

	it('stores every message so that a member reads it back with the key they were given', async () => {
		inTheClear = [message({ _id: 'm1', msg: 'первое' }), message({ _id: 'm2', msg: 'second', attachments: [{ text: 'quote' }] })];

		await encryptRoomHistory('r1');

		const [id, readAt, change] = Messages.setEncryptedHistoryContentById.secondCall.args;
		const read = await readAsMember(alice.privateKey, change.content);

		expect([id, readAt]).to.deep.equal(['m2', new Date(0)]);
		expect(read.payload).to.deep.equal({ msg: 'second', attachments: [{ text: 'quote' }] });
		expect(read.kid).to.equal(change.content.kid);
		expect(Subscriptions.addOldRoomKeyByRoomIdAndUserId.firstCall.args[2].e2eKeyId).to.equal(change.content.kid);
		expect(E2EHistoryEncryptions.setProgressByRoomId.lastCall.args).to.deep.equal([
			'r1',
			{ encrypted: 2, encryptedFiles: 0, skippedFiles: 0 },
		]);
		expect(E2EHistoryEncryptions.finishByRoomId.calledOnceWith('r1', 'done')).to.be.true;
	});

	it('reads a long history in pieces without missing or repeating messages sent at the same moment', async () => {
		inTheClear = Array.from({ length: 250 }, (_, index) =>
			message({ _id: `m${String(index).padStart(3, '0')}`, msg: `#${index}`, ts: new Date(Math.floor(index / 120)) }),
		);

		await encryptRoomHistory('r1');

		const encrypted = Messages.setEncryptedHistoryContentById.args.map(([id]) => id);
		expect(encrypted).to.have.lengthOf(250);
		expect(new Set(encrypted).size).to.equal(250);
		expect(Messages.findPlaintextHistoryByRoomId.firstCall.args[2]).to.deep.equal({ sort: { ts: 1 }, limit: 100 });
		expect(E2EHistoryEncryptions.setProgressByRoomId.lastCall.args[1]).to.include({ encrypted: 250 });
	});

	it('does not read again, within one go over the room, a message it could not encrypt', async () => {
		inTheClear = [message({ _id: 'm1', msg: 'stubborn' }), message({ _id: 'm2', msg: 'fine' })];
		Messages.setEncryptedHistoryContentById.withArgs('m1').resolves({ modifiedCount: 0 });

		await encryptRoomHistory('r1').catch(() => undefined);

		const readsOfTheFirstGo = Messages.findPlaintextHistoryByRoomId.args.slice(0, 2).map(([, from]) => from);
		expect(readsOfTheFirstGo).to.deep.equal([undefined, { ts: new Date(0), excludedIds: ['m1', 'm2'] }]);
	});

	it('encrypts the copy of the text a pin notice keeps', async () => {
		inTheClear = [message({ _id: 'pin', t: 'message_pinned', attachments: [{ text: 'pinned text' }] })];

		await encryptRoomHistory('r1');

		const [id, , attachments] = Messages.setEncryptedPinNoticeById.firstCall.args;
		const read = await readAsMember(alice.privateKey, attachments[0].content);

		expect(id).to.equal('pin');
		expect(attachments[0].text).to.equal('');
		expect(read.payload).to.deep.equal({ msg: 'pinned text' });
	});

	it('fails without touching a message when no member can receive the key', async () => {
		inTheClear = [message({ _id: 'm1', msg: 'hello' })];
		Users.findByIdsWithPublicE2EKey.callsFake(() => []);

		let error: unknown;
		await encryptRoomHistory('r1').catch((e: unknown) => {
			error = e;
		});

		expect(error).to.be.instanceOf(Error);
		expect(Messages.setEncryptedHistoryContentById.called).to.be.false;
		expect(E2EHistoryEncryptions.finishByRoomId.called).to.be.false;
	});

	it('removes a file stored in the clear only once the message points at its encrypted copy', async () => {
		inTheClear = [message({ _id: 'm1', files: [{ _id: 'old', name: 'a.txt', type: 'text/plain', size: 3, format: '' }] })];
		const copy = copyOf('old', 'new');
		files.reencryptMessageFiles.resolves({ reencrypted: [copy], created: [copy], removedFileIds: [], skipped: 2 });

		await encryptRoomHistory('r1');

		expect(Messages.setEncryptedHistoryContentById.firstCall.args[2].files).to.deep.equal([copy.stored]);
		expect(files.removeReplacedFiles.calledOnceWith('new')).to.be.true;
		expect(files.removeReplacedFiles.calledAfter(Messages.setEncryptedHistoryContentById)).to.be.true;
		expect(E2EHistoryEncryptions.setProgressByRoomId.lastCall.args[1]).to.deep.equal({ encrypted: 1, encryptedFiles: 1, skippedFiles: 2 });
	});

	it('leaves the files as they are when the workspace does not encrypt files', async () => {
		settingsGet.callsFake((key: string) => (key === 'Site_Url' ? 'https://chat.example' : key !== 'E2E_Enable_Encrypt_Files'));
		inTheClear = [message({ _id: 'm1', files: [{ _id: 'old', name: 'a.txt', type: 'text/plain', size: 3, format: '' }] })];

		await encryptRoomHistory('r1');

		expect(files.reencryptMessageFiles.called).to.be.false;
		expect(Messages.setEncryptedHistoryContentById.firstCall.args[2]).to.not.have.property('files');
	});

	it('drops the copies made for a message someone changed meanwhile, and encrypts it on another go', async () => {
		inTheClear = [message({ _id: 'm1', msg: 'edited meanwhile' })];
		const copy = copyOf('old', 'new');
		files.reencryptMessageFiles.onFirstCall().resolves({ reencrypted: [copy], created: [copy], removedFileIds: [], skipped: 0 });
		Messages.setEncryptedHistoryContentById.onFirstCall().resolves({ modifiedCount: 0 });

		await encryptRoomHistory('r1');

		expect(files.discardEncryptedCopy.calledOnceWith('new')).to.be.true;
		expect(files.removeReplacedFiles.called).to.be.false;
		expect(Messages.setEncryptedHistoryContentById.calledTwice).to.be.true;
		expect(E2EHistoryEncryptions.finishByRoomId.calledOnceWith('r1', 'done')).to.be.true;
	});

	it('does not call the room done while a message is left in the clear', async () => {
		inTheClear = [message({ _id: 'm1', msg: 'stubborn' })];
		Messages.setEncryptedHistoryContentById.resolves({ modifiedCount: 0 });

		let error: unknown;
		await encryptRoomHistory('r1').catch((e: unknown) => {
			error = e;
		});

		expect(error).to.be.instanceOf(Error).with.property('message').that.includes('1');
		expect(E2EHistoryEncryptions.finishByRoomId.called).to.be.false;
	});

	it('drops only the quotes of messages the readers of the room can fetch again', async () => {
		const quoteOf = (id: string, host = 'https://chat.example') => ({ text: `text of ${id}`, message_link: `${host}/group/x?msg=${id}` });
		const links = ['here', 'encrypted-here', 'elsewhere', 'removed', 'gone'].map((id) => quoteOf(id));
		const moved = quoteOf('here', 'https://old.example');
		inTheClear = [
			message({
				_id: 'm1',
				msg: [...links, moved].map(({ message_link: link }) => `[ ](${link})`).join(' '),
				attachments: [...links, moved],
			}),
		];
		Messages.findOneById.callsFake(async (id: string) => {
			const quoted: Record<string, Partial<IMessage>> = {
				'here': { rid: 'r1' },
				'encrypted-here': { rid: 'r1', t: 'e2e' },
				'elsewhere': { rid: 'r2' },
				'removed': { rid: 'r1', t: 'rm' },
			};
			return quoted[id] ?? null;
		});

		await encryptRoomHistory('r1');

		const { payload } = await readAsMember(alice.privateKey, Messages.setEncryptedHistoryContentById.firstCall.args[2].content);
		expect(payload.attachments).to.deep.equal([quoteOf('elsewhere'), quoteOf('removed'), quoteOf('gone'), moved]);
		expect(payload.msg).to.equal(`[ ](${links[0].message_link}) [ ](${links[1].message_link}) `);
	});

	it('leaves a message as it was when one of its files could not be stored again, and says why the room is not done', async () => {
		inTheClear = [
			message({ _id: 'm1', msg: 'with a file', files: [{ _id: 'old', name: 'a.txt', type: 'text/plain', size: 3, format: '' }] }),
			message({ _id: 'm2', msg: 'fine', ts: new Date(1) }),
		];
		files.reencryptMessageFiles.callsFake(async ({ _id }: IMessage) => {
			if (_id === 'm1') {
				throw new Error('The store holds 2 bytes of file old');
			}
			return noFiles;
		});

		let error: unknown;
		await encryptRoomHistory('r1').catch((e: unknown) => {
			error = e;
		});

		expect(Messages.setEncryptedHistoryContentById.args.map(([id]) => id)).to.deep.equal(['m2']);
		expect(error).to.be.instanceOf(Error);
		expect((error as Error).message)
			.to.include('1 message')
			.and.to.include('m1')
			.and.to.include('The store holds 2 bytes of file old');
		expect(E2EHistoryEncryptions.finishByRoomId.called).to.be.false;
	});

	it('tries again, on another go over the room, a message whose file could not be stored the first time', async () => {
		inTheClear = [message({ _id: 'm1', files: [{ _id: 'old', name: 'a.txt', type: 'text/plain', size: 3, format: '' }] })];
		files.reencryptMessageFiles.onFirstCall().rejects(new Error('storage is away'));

		await encryptRoomHistory('r1');

		expect(files.reencryptMessageFiles.calledTwice).to.be.true;
		expect(Messages.setEncryptedHistoryContentById.calledOnce).to.be.true;
		expect(E2EHistoryEncryptions.finishByRoomId.calledOnceWith('r1', 'done')).to.be.true;
	});

	it('makes the room list show an encrypted last message even when an earlier run already encrypted everything', async () => {
		await encryptRoomHistory('r1');

		expect(Rooms.resetLastMessageById.calledOnceWith('r1', { _id: 'm2', t: 'e2e' })).to.be.true;
		expect(notifyOnRoomChangedById.calledOnceWith('r1')).to.be.true;
		expect(E2EHistoryEncryptions.finishByRoomId.calledOnceWith('r1', 'done')).to.be.true;
	});

	it('finishes what a run that died left half done, and makes the room list show an encrypted last message', async () => {
		inTheClear = [message({ _id: 'm1', msg: 'hello' })];

		await encryptRoomHistory('r1');

		expect(files.finishInterruptedFileReplacements.firstCall.calledBefore(Messages.setEncryptedHistoryContentById.firstCall)).to.be.true;
		expect(files.finishInterruptedFileReplacements.calledTwice).to.be.true;
		expect(Rooms.resetLastMessageById.calledOnceWith('r1', { _id: 'm2', t: 'e2e' })).to.be.true;
		expect(notifyOnRoomChangedById.calledOnceWith('r1')).to.be.true;
	});

	it('has the clients that show the room load it again once its messages were rewritten', async () => {
		inTheClear = [message({ _id: 'm1', msg: 'hello' })];

		await encryptRoomHistory('r1');

		expect(broadcast.calledOnceWith('notify.importedMessages', { roomIds: ['r1'] })).to.be.true;
		expect(Messages.setEncryptedHistoryContentById.firstCall.calledBefore(broadcast.firstCall)).to.be.true;
	});

	it('has them load the room again also when some of its messages could not be encrypted', async () => {
		inTheClear = [
			message({ _id: 'm1', msg: 'hello' }),
			message({ _id: 'm2', files: [{ _id: 'old', name: 'a.txt', type: 'text/plain', size: 3, format: '' }] }),
		];
		files.reencryptMessageFiles.callsFake(async ({ files }: IMessage) => {
			if (files) {
				throw new Error('storage is away');
			}
			return noFiles;
		});

		await expect(encryptRoomHistory('r1')).to.be.rejectedWith('1 message(s) could not be encrypted');

		expect(Messages.setEncryptedHistoryContentById.calledOnce).to.be.true;
		expect(broadcast.calledOnceWith('notify.importedMessages', { roomIds: ['r1'] })).to.be.true;
	});

	it('has them load the room again when an earlier run already encrypted everything', async () => {
		await encryptRoomHistory('r1');

		expect(broadcast.calledOnceWith('notify.importedMessages', { roomIds: ['r1'] })).to.be.true;
	});
});
