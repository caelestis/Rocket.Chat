import { before, beforeEach, describe, it } from 'node:test';

import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const Subscriptions = {
	findOneByRoomIdAndUserId: sinon.stub(),
	setGroupE2EKeyAndOldRoomKeys: sinon.stub(),
	unsetGroupE2ESuggestedKeyAndOldRoomKeys: sinon.stub(),
};
const Rooms = { removeUsersFromE2EEQueueByRoomId: sinon.stub(), addUserIdToE2EEQueueByRoomIds: sinon.stub() };

const { handleSuggestedGroupKey } = proxyquire.noCallThru().load('./handleSuggestedGroupKey', {
	'../../notifyListener': { notifyOnSubscriptionChangedById: sinon.stub(), notifyOnRoomChangedById: sinon.stub() },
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
		sinon.reset();
		Rooms.removeUsersFromE2EEQueueByRoomId.resolves({ modifiedCount: 0 });
		Rooms.addUserIdToE2EEQueueByRoomIds.resolves({ modifiedCount: 0 });
		Subscriptions.unsetGroupE2ESuggestedKeyAndOldRoomKeys.resolves({ modifiedCount: 0 });
	});

	it('takes the suggested old keys when the member has none', async () => {
		subscription({ suggestedOldRoomKeys: [oldKey('k1'), oldKey('k2')] });

		await handleSuggestedGroupKey('accept', 'r1', 'alice', 'test');

		expect(Subscriptions.setGroupE2EKeyAndOldRoomKeys.calledOnceWith('sub1', 'suggested', [oldKey('k1'), oldKey('k2')])).to.be.true;
	});

	it('adds the suggested old keys the member lacks to the ones they have', async () => {
		subscription({ oldRoomKeys: [oldKey('history-1')], suggestedOldRoomKeys: [oldKey('k1'), oldKey('history-1'), oldKey('k2')] });

		await handleSuggestedGroupKey('accept', 'r1', 'alice', 'test');

		expect(Subscriptions.setGroupE2EKeyAndOldRoomKeys.firstCall.args).to.deep.equal([
			'sub1',
			'suggested',
			[oldKey('history-1'), oldKey('k1'), oldKey('k2')],
		]);
	});

	it('leaves the old keys of the member alone when the suggestion brings none they lack', async () => {
		subscription({ oldRoomKeys: [oldKey('k1')], suggestedOldRoomKeys: [oldKey('k1')] });

		await handleSuggestedGroupKey('accept', 'r1', 'alice', 'test');

		expect(Subscriptions.setGroupE2EKeyAndOldRoomKeys.calledOnceWith('sub1', 'suggested', undefined)).to.be.true;
	});

	it('stores nothing when the member rejects the key', async () => {
		subscription({ suggestedOldRoomKeys: [oldKey('k1')] });

		await handleSuggestedGroupKey('reject', 'r1', 'alice', 'test');

		expect(Subscriptions.setGroupE2EKeyAndOldRoomKeys.called).to.be.false;
		expect(Rooms.addUserIdToE2EEQueueByRoomIds.calledOnceWith(['r1'], 'alice')).to.be.true;
	});
});
