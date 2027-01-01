import { before, beforeEach, describe, it } from 'node:test';

import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const sandbox = sinon.createSandbox();

const Subscriptions = {
	findOneByRoomIdAndUserId: sandbox.stub(),
	setGroupE2EKeyAndOldRoomKeys: sandbox.stub(),
	unsetGroupE2ESuggestedKeyAndOldRoomKeys: sandbox.stub(),
};
const Rooms = { removeUsersFromE2EEQueueByRoomId: sandbox.stub(), addUserIdToE2EEQueueByRoomIds: sandbox.stub() };

const notifyOnSubscriptionChangedById = sandbox.stub();
const { handleSuggestedGroupKey } = proxyquire.noCallThru().load('./handleSuggestedGroupKey', {
	'../../notifyListener': { notifyOnSubscriptionChangedById, notifyOnRoomChangedById: sandbox.stub() },
});

const oldKey = (e2eKeyId: string) => ({ e2eKeyId, ts: new Date(0), E2EKey: `wrapped-${e2eKeyId}` });

const subscription = (extra: Record<string, unknown>) =>
	Subscriptions.findOneByRoomIdAndUserId.resolves({ _id: 'sub1', rid: 'r1', E2ESuggestedKey: 'suggested', ...extra });

describe('handleSuggestedGroupKey', () => {
	before(() => {
		mockModel('Subscriptions', Subscriptions);
		mockModel('Rooms', Rooms);
	});

	beforeEach(() => {
		sandbox.reset();
		Rooms.removeUsersFromE2EEQueueByRoomId.resolves({ modifiedCount: 0 });
		Rooms.addUserIdToE2EEQueueByRoomIds.resolves({ modifiedCount: 0 });
		Subscriptions.unsetGroupE2ESuggestedKeyAndOldRoomKeys.resolves({ modifiedCount: 1 });
		Subscriptions.setGroupE2EKeyAndOldRoomKeys.resolves({ modifiedCount: 1 });
	});

	it('accepts the current suggestion without writing the snapshot of old keys back', async () => {
		subscription({ oldRoomKeys: [oldKey('history-1')], suggestedOldRoomKeys: [oldKey('k1'), oldKey('history-1'), oldKey('k2')] });
		await handleSuggestedGroupKey('accept', 'r1', 'alice', 'test');

		expect(Subscriptions.setGroupE2EKeyAndOldRoomKeys.calledOnceWithExactly('sub1', 'suggested')).to.be.true;
		expect(Subscriptions.unsetGroupE2ESuggestedKeyAndOldRoomKeys.called).to.be.false;
		expect(notifyOnSubscriptionChangedById.calledOnceWith('sub1')).to.be.true;
		expect(Rooms.removeUsersFromE2EEQueueByRoomId.calledOnceWith('r1', ['alice'])).to.be.true;
	});

	it('does not consume a newer suggestion or update the queue after losing the race', async () => {
		subscription({});
		Subscriptions.setGroupE2EKeyAndOldRoomKeys.resolves({ modifiedCount: 0 });
		await handleSuggestedGroupKey('accept', 'r1', 'alice', 'test');

		expect(Subscriptions.unsetGroupE2ESuggestedKeyAndOldRoomKeys.called).to.be.false;
		expect(notifyOnSubscriptionChangedById.called).to.be.false;
		expect(Rooms.removeUsersFromE2EEQueueByRoomId.called).to.be.false;
	});

	it('leaves the queue alone if the rejected suggestion has changed', async () => {
		subscription({});
		Subscriptions.unsetGroupE2ESuggestedKeyAndOldRoomKeys.resolves({ modifiedCount: 0 });
		await handleSuggestedGroupKey('reject', 'r1', 'alice', 'test');

		expect(Subscriptions.unsetGroupE2ESuggestedKeyAndOldRoomKeys.calledOnceWithExactly('sub1', 'suggested')).to.be.true;
		expect(Rooms.addUserIdToE2EEQueueByRoomIds.called).to.be.false;
	});

	it('stores nothing when the member rejects the key', async () => {
		subscription({ suggestedOldRoomKeys: [oldKey('k1')] });

		await handleSuggestedGroupKey('reject', 'r1', 'alice', 'test');

		expect(Subscriptions.setGroupE2EKeyAndOldRoomKeys.called).to.be.false;
		expect(Rooms.addUserIdToE2EEQueueByRoomIds.calledOnceWith(['r1'], 'alice')).to.be.true;
	});
});
