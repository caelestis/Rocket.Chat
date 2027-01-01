import { before, beforeEach, describe, it } from 'node:test';

import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import sinon from 'sinon';

import { listUnencryptedRooms } from './listUnencryptedRooms';

const sandbox = sinon.createSandbox();

const Rooms = { findPaginatedUnencryptedByTypesAndNameContaining: sandbox.stub() };
const Subscriptions = { countActiveUsersWithPublicE2EKeyByRoomIds: sandbox.stub() };
const Messages = { findLatestOfTypeByRoomIds: sandbox.stub() };

const page = (rooms: Record<string, unknown>[], total = rooms.length) =>
	Rooms.findPaginatedUnencryptedByTypesAndNameContaining.returns({
		cursor: { toArray: async () => rooms },
		totalCount: Promise.resolve(total),
	});

const request = { types: ['p', 'd', 'c'] as const, sortBy: 'lm', sortDirection: 'desc', offset: 0, count: 25 } as const;

describe('listUnencryptedRooms', () => {
	before(() => {
		mockModel('Rooms', Rooms);
		mockModel('Subscriptions', Subscriptions);
		mockModel('Messages', Messages);
	});

	beforeEach(() => {
		sandbox.reset();
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([]);
		Messages.findLatestOfTypeByRoomIds.resolves([]);
	});

	it('tells who turned encryption off and when, from the room system message', async () => {
		const at = new Date('2026-12-30T10:00:00Z');
		page([{ _id: 'r1', t: 'p', name: 'plans', usersCount: 3 }]);
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([{ _id: 'r1', count: 2 }]);
		Messages.findLatestOfTypeByRoomIds.resolves([{ _id: 'r1', ts: at, u: { _id: 'u1', username: 'alice', name: 'Alice' } }]);

		const { rooms } = await listUnencryptedRooms(request);

		expect(Messages.findLatestOfTypeByRoomIds.calledOnceWith(['r1'], 'room_e2e_disabled')).to.be.true;
		expect(rooms).to.deep.equal([
			{
				_id: 'r1',
				t: 'p',
				name: 'plans',
				usersCount: 3,
				membersWithKeys: 2,
				disabled: { at, by: { _id: 'u1', username: 'alice', name: 'Alice' } },
			},
		]);
	});

	it('leaves out who and when for a room that never had encryption', async () => {
		page([{ _id: 'r1', t: 'p', usersCount: 1 }]);
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([{ _id: 'r1', count: 1 }]);

		const { rooms } = await listUnencryptedRooms(request);

		expect(rooms[0]).to.not.have.property('disabled');
		expect(rooms[0]).to.not.have.property('blocker');
	});

	it('says why a room cannot be encrypted', async () => {
		page([
			{ _id: 'public', t: 'c', usersCount: 4 },
			{ _id: 'nokeys', t: 'p', usersCount: 2 },
			{ _id: 'fed', t: 'p', usersCount: 2, federated: true },
		]);
		Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.resolves([
			{ _id: 'public', count: 4 },
			{ _id: 'fed', count: 2 },
		]);

		const { rooms } = await listUnencryptedRooms(request);

		expect(rooms.map(({ _id, blocker, membersWithKeys }) => ({ _id, blocker, membersWithKeys }))).to.deep.equal([
			{ _id: 'public', blocker: 'public-room', membersWithKeys: 4 },
			{ _id: 'nokeys', blocker: 'no-member-with-key', membersWithKeys: 0 },
			{ _id: 'fed', blocker: 'federated', membersWithKeys: 2 },
		]);
		expect(rooms[2]).to.not.have.property('federated');
	});

	it('pages and sorts in the database and reports the total', async () => {
		page([{ _id: 'r1', t: 'd', usersCount: 2 }], 40);

		const result = await listUnencryptedRooms({
			...request,
			filter: 'ali',
			types: ['d'],
			sortBy: 'name',
			sortDirection: 'asc',
			offset: 25,
		});

		const [types, name, options] = Rooms.findPaginatedUnencryptedByTypesAndNameContaining.firstCall.args;
		expect(types).to.deep.equal(['d']);
		expect(name).to.equal('ali');
		expect(options).to.include({ skip: 25, limit: 25 });
		expect(options.sort).to.deep.equal({ name: 1, _id: 1 });
		expect(result).to.include({ count: 1, offset: 25, total: 40 });
	});

	it('does not query members or messages when the page is empty', async () => {
		page([]);

		const result = await listUnencryptedRooms(request);

		expect(result.rooms).to.deep.equal([]);
		expect(Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds.called).to.be.false;
		expect(Messages.findLatestOfTypeByRoomIds.called).to.be.false;
	});
});
