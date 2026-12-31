import { before, beforeEach, describe, it } from 'node:test';

import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const Rooms = { findByIds: sinon.stub() };
const Subscriptions = { countActiveUsersWithPublicE2EKeyByRoomIds: sinon.stub() };
const E2EHistoryEncryptions = { startByRoomId: sinon.stub() };
const settingsGet = sinon.stub();
const saveRoomEncrypted = sinon.stub();
const notifyOnRoomChangedById = sinon.stub();
const queueHistoryEncryption = sinon.stub();

const encryptionCandidates = proxyquire.noCallThru().load('../encryptionCandidates', {
	'../../settings': { settings: { get: settingsGet } },
});

const { startRoomsHistoryEncryption } = proxyquire.noCallThru().load('./startRoomsHistoryEncryption', {
	'./historyEncryptionQueue': { queueHistoryEncryption },
	'../../notifyListener': { notifyOnRoomChangedById },
	'../../rooms/settings/saveRoomEncrypted': { saveRoomEncrypted },
	'../encryptionCandidates': encryptionCandidates,
});

const admin = { _id: 'admin', username: 'root', name: 'Admin' };

const withRooms = (rooms: Record<string, unknown>[]) => {
	Rooms.findByIds.returns({ toArray: async () => rooms });
	Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves(rooms.map(({ _id, keys = 1 }) => ({ _id, count: keys })));
};

describe('startRoomsHistoryEncryption', () => {
	before(() => {
		mockModel('Rooms', Rooms);
		mockModel('Subscriptions', Subscriptions);
		mockModel('E2EHistoryEncryptions', E2EHistoryEncryptions);
	});

	beforeEach(() => {
		sinon.reset();
		settingsGet.callsFake((key: string) => key === 'E2E_Enable');
		E2EHistoryEncryptions.startByRoomId.resolves(true);
	});

	it('lines up an encrypted room in the name of the administrator who asked', async () => {
		withRooms([{ _id: 'r1', t: 'p', encrypted: true }]);

		const result = await startRoomsHistoryEncryption(['r1'], admin);

		expect(result).to.deep.equal({ started: ['r1'], skipped: [] });
		expect(saveRoomEncrypted.called).to.be.false;
		expect(queueHistoryEncryption.calledOnceWith('r1')).to.be.true;

		const [run, lostBefore] = E2EHistoryEncryptions.startByRoomId.firstCall.args;
		expect(run).to.include({ _id: 'r1', status: 'queued', total: 0, encrypted: 0, encryptedFiles: 0, skippedFiles: 0, recipients: 0 });
		expect(run.startedBy).to.deep.equal({ _id: 'admin', username: 'root' });
		expect(run.aliveAt.getTime() - lostBefore.getTime()).to.equal(2 * 60 * 1000);
	});

	it('turns encryption on first in a room that is not encrypted yet', async () => {
		withRooms([{ _id: 'r1', t: 'd' }]);

		await startRoomsHistoryEncryption(['r1'], admin);

		expect(saveRoomEncrypted.calledOnceWith('r1', true, admin)).to.be.true;
		expect(saveRoomEncrypted.calledBefore(E2EHistoryEncryptions.startByRoomId)).to.be.true;
		expect(notifyOnRoomChangedById.calledOnceWith('r1')).to.be.true;
		expect(queueHistoryEncryption.calledOnceWith('r1')).to.be.true;
	});

	it('skips the rooms it cannot work on and says why', async () => {
		withRooms([
			{ _id: 'public', t: 'c' },
			{ _id: 'nokeys', t: 'p', keys: 0 },
			{ _id: 'fed', t: 'p', federated: true },
			{ _id: 'visitor-chat', t: 'l' },
			{ _id: 'busy', t: 'p', encrypted: true },
			{ _id: 'ok', t: 'p' },
		]);
		E2EHistoryEncryptions.startByRoomId.callsFake(async ({ _id }: { _id: string }) => _id !== 'busy');

		const result = await startRoomsHistoryEncryption(['public', 'nokeys', 'fed', 'visitor-chat', 'gone', 'busy', 'ok', 'ok'], admin);

		expect(result).to.deep.equal({
			started: ['ok'],
			skipped: [
				{ rid: 'public', reason: 'public-room' },
				{ rid: 'nokeys', reason: 'no-member-with-key' },
				{ rid: 'fed', reason: 'federated' },
				{ rid: 'visitor-chat', reason: 'room-not-found' },
				{ rid: 'gone', reason: 'room-not-found' },
				{ rid: 'busy', reason: 'already-running' },
			],
		});
		expect(queueHistoryEncryption.args).to.deep.equal([['ok']]);
		expect(saveRoomEncrypted.args).to.deep.equal([['ok', true, admin]]);
	});

	it('refuses when end-to-end encryption is off for the workspace', async () => {
		settingsGet.returns(false);

		let error: any;
		await startRoomsHistoryEncryption(['r1'], admin).catch((e: unknown) => {
			error = e;
		});

		expect(error).to.have.property('error', 'error-e2e-disabled');
		expect(E2EHistoryEncryptions.startByRoomId.called).to.be.false;
	});
});
