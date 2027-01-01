import { before, beforeEach, describe, it } from 'node:test';

import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const sandbox = sinon.createSandbox();

const Rooms = { findOneById: sandbox.stub() };
const Users = { findOneById: sandbox.stub() };
const Subscriptions = {
	findOneByRoomIdAndUserId: sandbox.stub(),
	findUsersMissingHistoryKeysByRoomId: sandbox.stub(),
	addOldRoomKeyByRoomIdAndUserId: sandbox.stub(),
};
const canAccessRoomIdAsync = sandbox.stub();
const notifyOnSubscriptionChanged = sandbox.stub();
const { historyKeyRecipients, provideHistoryKeys } = proxyquire.noCallThru().load('./shareHistoryKeys', {
	'../../authorization/canAccessRoom': { canAccessRoomIdAsync },
	'../../notifyListener': { notifyOnSubscriptionChanged },
	'../encryptionCandidates': { assertEncryptionIsAvailable: sandbox.stub() },
});

const ts = new Date(7);
const key = (e2eKeyId: string) => ({ e2eKeyId, E2EKey: e2eKeyId + Buffer.alloc(256).toString('base64') });
const delivery = { rid: 'room', uid: 'bob', publicKey: 'bob-public', keys: [key('history-1')] };

describe('history key sharing', () => {
	before(() => {
		mockModel('Subscriptions', Subscriptions);
		mockModel('Rooms', Rooms);
		mockModel('Users', Users);
	});

	beforeEach(() => {
		sandbox.reset();
		canAccessRoomIdAsync.resolves(true);
		Rooms.findOneById.resolves({ encrypted: true });
		Users.findOneById.resolves({ active: true, e2e: { public_key: 'bob-public' } });
		Subscriptions.findOneByRoomIdAndUserId.resolves({
			E2EKey: 'current',
			oldRoomKeys: [
				{ e2eKeyId: 'group', ts },
				{ e2eKeyId: 'history-1', ts },
			],
		});
		Subscriptions.addOldRoomKeyByRoomIdAndUserId.resolves({ _id: 'sub' });
	});

	it('looks for missing history keys alone and resumes after the last returned user', async () => {
		const users = Array.from({ length: 51 }, (_, i) => ({ _id: String(i), publicKey: 'public', missing: ['history-1'] }));
		Subscriptions.findUsersMissingHistoryKeysByRoomId.returns({ toArray: async () => users });
		const page = await historyKeyRecipients('alice', 'room', 'previous');
		expect(page).to.deep.equal({ users: users.slice(0, 50), next: '49' });
		expect(Subscriptions.findUsersMissingHistoryKeysByRoomId.calledOnceWithExactly('room', ['history-1'], 'previous', 51)).to.be.true;
	});

	it('requires the sender to be an authorized member with a current room key', async () => {
		canAccessRoomIdAsync.resolves(false);
		await expect(historyKeyRecipients('alice', 'room')).to.be.rejectedWith('Invalid room');
		canAccessRoomIdAsync.resolves(true);
		Subscriptions.findOneByRoomIdAndUserId.resolves(null);
		await expect(provideHistoryKeys('alice', delivery)).to.be.rejectedWith('Invalid room');
		expect(Subscriptions.addOldRoomKeyByRoomIdAndUserId.called).to.be.false;
	});

	it('only adds owned history keys wrapped for the current recipient key', async () => {
		const keys = [...delivery.keys, key('group'), key('history-other'), { ...key('history-1'), E2EKey: 'invalid' }];
		expect(await provideHistoryKeys('alice', { ...delivery, keys })).to.equal(1);
		expect(Subscriptions.addOldRoomKeyByRoomIdAndUserId.calledOnceWithExactly('room', 'bob', { ...delivery.keys[0], ts }, true)).to.be.true;
		expect(notifyOnSubscriptionChanged.calledOnceWith({ _id: 'sub' })).to.be.true;
	});

	it('ignores a stale public key, a former member and a concurrent delivery', async () => {
		expect(await provideHistoryKeys('alice', { ...delivery, publicKey: 'old' })).to.equal(0);
		canAccessRoomIdAsync.withArgs('room', 'bob').resolves(false);
		expect(await provideHistoryKeys('alice', delivery)).to.equal(0);
		expect(Subscriptions.addOldRoomKeyByRoomIdAndUserId.called).to.be.false;
		canAccessRoomIdAsync.withArgs('room', 'bob').resolves(true);
		Subscriptions.addOldRoomKeyByRoomIdAndUserId.resolves(null);
		expect(await provideHistoryKeys('alice', delivery)).to.equal(0);
		expect(notifyOnSubscriptionChanged.called).to.be.false;
	});
});
