import { before, beforeEach, describe, it } from 'node:test';

import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import sinon from 'sinon';

import { listRoomsHistoryEncryption } from './listRoomsHistoryEncryption';

const sandbox = sinon.createSandbox();

const Rooms = { findPaginatedEncryptedByTypesAndNameContaining: sandbox.stub() };
const Subscriptions = { countActiveUsersWithPublicE2EKeyByRoomIds: sandbox.stub() };
const Messages = { hasPlaintextHistoryByRoomId: sandbox.stub(), findVisibleByIds: sandbox.stub() };
const E2EHistoryEncryptions = { findByRoomIds: sandbox.stub() };

const page = (rooms: Record<string, unknown>[], total = rooms.length) =>
	Rooms.findPaginatedEncryptedByTypesAndNameContaining.returns({
		cursor: { toArray: async () => rooms },
		totalCount: Promise.resolve(total),
	});

const list = (extra = {}) =>
	listRoomsHistoryEncryption({ sortBy: 'lm', sortDirection: 'desc', offset: 0, count: 25, ...extra } as Parameters<
		typeof listRoomsHistoryEncryption
	>[0]);

const run = (extra: Record<string, unknown>) => ({
	_updatedAt: new Date(),
	runId: 'private-run-id',
	startedAt: new Date(1000),
	startedBy: { _id: 'admin', username: 'root' },
	aliveAt: new Date(),
	total: 10,
	encrypted: 4,
	encryptedFiles: 1,
	skippedFiles: 0,
	recipients: 3,
	...extra,
});

describe('listRoomsHistoryEncryption', () => {
	before(() => {
		mockModel('Rooms', Rooms);
		mockModel('Subscriptions', Subscriptions);
		mockModel('Messages', Messages);
		mockModel('E2EHistoryEncryptions', E2EHistoryEncryptions);
	});

	beforeEach(() => {
		sandbox.reset();
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([]);
		Messages.hasPlaintextHistoryByRoomId.resolves(false);
		E2EHistoryEncryptions.findByRoomIds.returns({ toArray: async () => [] });
	});

	it('asks for the encrypted chat rooms, sorted and paged as requested', async () => {
		page([]);

		await list({ filter: '  fin ', sortBy: 'name', sortDirection: 'asc', offset: 50 });

		const [types, name, options] = Rooms.findPaginatedEncryptedByTypesAndNameContaining.firstCall.args;
		expect(types).to.deep.equal(['c', 'p', 'd']);
		expect(name).to.equal('fin');
		expect(options).to.include({ skip: 50, limit: 25 });
		expect(options.sort).to.deep.equal({ name: 1, _id: 1 });
	});

	it('tells of each room whether history is left in the clear and what was done about it', async () => {
		page([
			{ _id: 'r1', t: 'p', name: 'finance', federated: false },
			{ _id: 'r2', t: 'd', usernames: ['a', 'b'] },
		]);
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([
			{ _id: 'r1', count: 3 },
			{ _id: 'r2', count: 2 },
		]);
		Messages.hasPlaintextHistoryByRoomId.callsFake(async (rid: string) => rid === 'r1');
		E2EHistoryEncryptions.findByRoomIds.returns({ toArray: async () => [run({ _id: 'r1', status: 'running' })] });

		const { rooms, total } = await list();

		expect(total).to.equal(2);
		expect(rooms[0]).to.deep.include({ _id: 'r1', name: 'finance', hasPlaintextHistory: true, membersWithKeys: 3 });
		expect(rooms[0]).to.not.have.property('federated');
		expect(rooms[0].history).to.deep.equal({
			status: 'running',
			startedAt: new Date(1000),
			startedBy: { _id: 'admin', username: 'root' },
			total: 10,
			encrypted: 4,
			encryptedFiles: 1,
			skippedFiles: 0,
			recipients: 3,
		});
		expect(rooms[1]).to.deep.include({ _id: 'r2', hasPlaintextHistory: false, membersWithKeys: 2 });
		expect(rooms[1]).to.not.have.property('history');
	});

	it('offers a repair for a stale room preview without returning the cached message', async () => {
		page([
			{ _id: 'stale', t: 'p', lastMessage: { _id: 'm1', msg: 'previously cached' } },
			{ _id: 'reply', t: 'p', lastMessage: { _id: 'm2', t: 'e2e', tmid: 'parent' } },
			{ _id: 'shown', t: 'p', lastMessage: { _id: 'm3', t: 'e2e', tmid: 'parent', tshow: true } },
		]);
		Messages.findVisibleByIds.returns({ toArray: async () => [{ _id: 'm1', t: 'e2e' }] });
		const { rooms } = await list();
		expect(rooms[0]).to.include({ hasPlaintextHistory: true, needsPreviewRefresh: true });
		expect(rooms[0]).not.to.have.property('lastMessage');
		expect(rooms[1]).to.include({ hasPlaintextHistory: false, needsPreviewRefresh: true });
		expect(rooms[2]).not.to.have.property('needsPreviewRefresh');
	});

	it('shows a run that gave no sign of life for too long as interrupted', async () => {
		page([
			{ _id: 'r1', t: 'p' },
			{ _id: 'r2', t: 'p' },
			{ _id: 'r3', t: 'p' },
		]);
		const longAgo = new Date(Date.now() - 10 * 60 * 1000);
		E2EHistoryEncryptions.findByRoomIds.returns({
			toArray: async () => [
				run({ _id: 'r1', status: 'running', aliveAt: longAgo }),
				run({ _id: 'r2', status: 'queued', aliveAt: longAgo }),
				run({ _id: 'r3', status: 'done', aliveAt: longAgo, finishedAt: longAgo }),
			],
		});

		const { rooms } = await list();

		expect(rooms.map(({ history }) => history?.status)).to.deep.equal(['interrupted', 'interrupted', 'done']);
	});

	it('says why the history of a room cannot be encrypted', async () => {
		page([{ _id: 'r1', t: 'p' }]);

		const { rooms } = await list();

		expect(rooms[0].blocker).to.equal('no-member-with-key');
	});

	it('asks nothing more when the page is empty', async () => {
		page([], 7);

		const result = await list({ offset: 100 });

		expect(result).to.deep.equal({ rooms: [], count: 0, offset: 100, total: 7 });
		expect(Messages.hasPlaintextHistoryByRoomId.called).to.be.false;
		expect(E2EHistoryEncryptions.findByRoomIds.called).to.be.false;
	});
});
