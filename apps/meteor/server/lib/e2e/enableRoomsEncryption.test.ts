import { before, beforeEach, describe, it } from 'node:test';

import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const sandbox = sinon.createSandbox();

const Rooms = { findByIds: sandbox.stub() };
const Subscriptions = { countActiveUsersWithPublicE2EKeyByRoomIds: sandbox.stub() };
const settingsGet = sandbox.stub();
const saveRoomEncrypted = sandbox.stub();
const notifyOnRoomChangedById = sandbox.stub();

const encryptionCandidates = proxyquire.noCallThru().load('./encryptionCandidates', {
	'../../settings': { settings: { get: settingsGet } },
});

const { enableRoomsEncryption } = proxyquire.noCallThru().load('./enableRoomsEncryption', {
	'./encryptionCandidates': encryptionCandidates,
	'../notifyListener': { notifyOnRoomChangedById },
	'../rooms/settings/saveRoomEncrypted': { saveRoomEncrypted },
});

const admin = { _id: 'admin', username: 'admin', name: 'Admin' };

const withRooms = (rooms: Record<string, unknown>[]) => Rooms.findByIds.returns({ toArray: async () => rooms });

describe('enableRoomsEncryption', () => {
	before(() => {
		mockModel('Rooms', Rooms);
		mockModel('Subscriptions', Subscriptions);
	});

	beforeEach(() => {
		sandbox.reset();
		settingsGet.callsFake((key: string) => key === 'E2E_Enable');
		saveRoomEncrypted.resolves({ modifiedCount: 1 });
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([]);
	});

	it('turns encryption on in every room that can take it and tells the clients', async () => {
		withRooms([
			{ _id: 'r1', t: 'p' },
			{ _id: 'r2', t: 'd', encrypted: false },
		]);
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([
			{ _id: 'r1', count: 3 },
			{ _id: 'r2', count: 1 },
		]);

		const result = await enableRoomsEncryption(['r1', 'r2'], admin);

		expect(result).to.deep.equal({ enabled: ['r1', 'r2'], skipped: [] });
		expect(saveRoomEncrypted.args).to.deep.equal([
			['r1', true, admin],
			['r2', true, admin],
		]);
		expect(notifyOnRoomChangedById.args).to.deep.equal([['r1'], ['r2']]);
	});

	it('skips the rooms it cannot encrypt and says why', async () => {
		withRooms([
			{ _id: 'public', t: 'c' },
			{ _id: 'nokeys', t: 'p' },
			{ _id: 'fed', t: 'p', federated: true },
			{ _id: 'done', t: 'p', encrypted: true },
			{ _id: 'ok', t: 'p' },
		]);
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([
			{ _id: 'public', count: 2 },
			{ _id: 'fed', count: 2 },
			{ _id: 'ok', count: 2 },
		]);

		const result = await enableRoomsEncryption(['public', 'nokeys', 'fed', 'done', 'gone', 'ok'], admin);

		expect(result).to.deep.equal({
			enabled: ['ok'],
			skipped: [
				{ rid: 'public', reason: 'public-room' },
				{ rid: 'nokeys', reason: 'no-member-with-key' },
				{ rid: 'fed', reason: 'federated' },
				{ rid: 'done', reason: 'already-encrypted' },
				{ rid: 'gone', reason: 'room-not-found' },
			],
		});
		expect(saveRoomEncrypted.calledOnceWith('ok', true, admin)).to.be.true;
	});

	it('leaves alone a room that is not a channel, group or direct message', async () => {
		withRooms([{ _id: 'visitor-chat', t: 'l' }]);
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([{ _id: 'visitor-chat', count: 2 }]);

		const result = await enableRoomsEncryption(['visitor-chat'], admin);

		expect(result).to.deep.equal({ enabled: [], skipped: [{ rid: 'visitor-chat', reason: 'room-not-found' }] });
		expect(saveRoomEncrypted.called).to.be.false;
	});

	it('handles a room listed twice only once', async () => {
		withRooms([{ _id: 'r1', t: 'p' }]);
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([{ _id: 'r1', count: 1 }]);

		const result = await enableRoomsEncryption(['r1', 'r1'], admin);

		expect(result).to.deep.equal({ enabled: ['r1'], skipped: [] });
		expect(saveRoomEncrypted.calledOnce).to.be.true;
	});

	it('reports the other administrator winning a concurrent enablement', async () => {
		withRooms([{ _id: 'r1', t: 'p' }]);
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([{ _id: 'r1', count: 1 }]);
		saveRoomEncrypted.resolves({ modifiedCount: 0 });

		expect(await enableRoomsEncryption(['r1'], admin)).to.deep.equal({
			enabled: [],
			skipped: [{ rid: 'r1', reason: 'already-encrypted' }],
		});
		expect(notifyOnRoomChangedById.called).to.be.false;
	});

	it('refuses when end-to-end encryption is off for the workspace', async () => {
		settingsGet.returns(false);

		let error: any;
		await enableRoomsEncryption(['r1'], admin).catch((e: unknown) => {
			error = e;
		});

		expect(error).to.have.property('error', 'error-e2e-disabled');
		expect(Rooms.findByIds.called).to.be.false;
		expect(saveRoomEncrypted.called).to.be.false;
	});
});
