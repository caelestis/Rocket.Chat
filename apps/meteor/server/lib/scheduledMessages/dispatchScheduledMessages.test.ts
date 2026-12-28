import { beforeEach, describe, it } from 'node:test';

import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const models = {
	Users: { findOneById: sinon.stub() },
	Rooms: { findOneById: sinon.stub() },
	Subscriptions: { findOneByRoomIdAndUserId: sinon.stub() },
	Uploads: { findOneByIdAndUserIdAndRoomId: sinon.stub(), confirmTemporaryFile: sinon.stub() },
	ScheduledMessages: { claimDue: sinon.stub(), markSent: sinon.stub(), markFailed: sinon.stub(), releaseStuck: sinon.stub() },
};
const canAccessRoomAsync = sinon.stub();
const executeSendMessage = sinon.stub();
const sendFilesMessage = sinon.stub();
const deleteById = sinon.stub();

const { deliverScheduledMessage, dispatchDueScheduledMessages, discardScheduledFiles } = proxyquire
	.noCallThru()
	.load('./dispatchScheduledMessages', {
		'@rocket.chat/models': models,
		'../authorization/canAccessRoom': { canAccessRoomAsync },
		'../logger/system': { SystemLogger: { warn: sinon.stub() } },
		'../media/file-upload': { FileUpload: { getStore: () => ({ deleteById }) } },
		'../../meteor-methods/messages/sendMessage': { executeSendMessage },
		'../../meteor-methods/messages/sendFilesMessage': { sendFilesMessage },
	});

const record = (overrides: Record<string, unknown> = {}) => ({
	_id: 'sm1',
	rid: 'rid',
	uid: 'uid',
	status: 'sending',
	scheduledAt: new Date(),
	message: { _id: 'mid', msg: '', t: 'e2e', content: { algorithm: 'rc.v2.aes-sha2', ciphertext: 'c' } },
	files: [],
	createdAt: new Date(),
	_updatedAt: new Date(),
	...overrides,
});

describe('deliverScheduledMessage', () => {
	beforeEach(() => {
		Object.values(models).forEach((model) => Object.values(model).forEach((stub) => stub.reset()));
		[canAccessRoomAsync, executeSendMessage, sendFilesMessage, deleteById].forEach((stub) => stub.reset());
		models.Users.findOneById.resolves({ _id: 'uid', active: true, username: 'author' });
		models.Rooms.findOneById.resolves({ _id: 'rid' });
		models.Subscriptions.findOneByRoomIdAndUserId.resolves({ _id: 'sub' });
		canAccessRoomAsync.resolves(true);
		executeSendMessage.resolves({ _id: 'mid' });
		sendFilesMessage.resolves({ _id: 'mid' });
		models.ScheduledMessages.markSent.resolves();
		models.ScheduledMessages.markFailed.resolves();
		models.ScheduledMessages.releaseStuck.resolves();
	});

	it('replays the stored ciphertext as the author and marks the record sent', async () => {
		await deliverScheduledMessage(record());

		expect(executeSendMessage.calledOnce).to.be.true;
		const [uid, payload] = executeSendMessage.firstCall.args;
		expect(uid).to.equal('uid');
		expect(payload).to.deep.include({ _id: 'mid', rid: 'rid', t: 'e2e', msg: '' });
		expect(payload.content).to.deep.equal({ algorithm: 'rc.v2.aes-sha2', ciphertext: 'c' });
		// A `tmid: null` would hide the message from the room timeline.
		expect(payload).to.not.have.property('tmid');
		expect(models.ScheduledMessages.markSent.calledWith('sm1', 'mid')).to.be.true;
	});

	it('confirms the reserved uploads into the message when there are files', async () => {
		models.Uploads.findOneByIdAndUserIdAndRoomId.resolves({ _id: 'f1', name: 'hashed', type: 'application/octet-stream', size: 1 });
		const withFile = record({ files: [{ fileId: 'f1', fileContent: { algorithm: 'rc.v2.aes-sha2', ciphertext: 'meta' } }] });

		await deliverScheduledMessage(withFile);

		expect(executeSendMessage.called).to.be.false;
		const [uid, { roomId, files, msgData }] = sendFilesMessage.firstCall.args;
		expect(uid).to.equal('uid');
		expect(roomId).to.equal('rid');
		expect(files[0]).to.deep.include({ _id: 'f1', content: { algorithm: 'rc.v2.aes-sha2', ciphertext: 'meta' } });
		expect(msgData).to.deep.include({ _id: 'mid', t: 'e2e' });
		expect(models.Uploads.confirmTemporaryFile.calledWith('f1', 'uid')).to.be.true;
		expect(models.ScheduledMessages.markSent.calledOnce).to.be.true;
	});

	it('marks the record failed instead of sending when the author left the room or was deactivated', async () => {
		models.Subscriptions.findOneByRoomIdAndUserId.resolves(null);
		await deliverScheduledMessage(record());

		models.Subscriptions.findOneByRoomIdAndUserId.resolves({ _id: 'sub' });
		models.Users.findOneById.resolves({ _id: 'uid', active: false });
		await deliverScheduledMessage(record());

		expect(executeSendMessage.called).to.be.false;
		expect(models.ScheduledMessages.markFailed.callCount).to.equal(2);
		expect(models.ScheduledMessages.markFailed.firstCall.args[1]).to.equal('error-scheduled-author-not-in-room');
		expect(models.ScheduledMessages.markFailed.secondCall.args[1]).to.equal('error-scheduled-author-inactive');
	});

	it('records a send failure without throwing', async () => {
		executeSendMessage.rejects(new Error('error-not-allowed'));

		await deliverScheduledMessage(record());

		expect(models.ScheduledMessages.markFailed.calledWith('sm1', 'error-not-allowed')).to.be.true;
	});

	it('dispatches every due record it can claim, releasing stuck ones first', async () => {
		models.ScheduledMessages.claimDue
			.onFirstCall()
			.resolves(record({ _id: 'a' }))
			.onSecondCall()
			.resolves(record({ _id: 'b' }))
			.onThirdCall()
			.resolves(null);

		const count = await dispatchDueScheduledMessages();

		expect(count).to.equal(2);
		expect(models.ScheduledMessages.releaseStuck.calledOnce).to.be.true;
		expect(executeSendMessage.callCount).to.equal(2);
	});

	it('deletes reserved uploads when a schedule is discarded', async () => {
		deleteById.resolves();
		await discardScheduledFiles([{ fileId: 'f1' }, { fileId: 'f2' }]);

		expect(deleteById.calledWith('f1')).to.be.true;
		expect(deleteById.calledWith('f2')).to.be.true;
	});
});
