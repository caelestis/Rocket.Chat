import type { IScheduledMessage, IUpload } from '@rocket.chat/core-typings';
import { Rooms, ScheduledMessages, Subscriptions, Uploads, Users } from '@rocket.chat/models';

import { sendFilesMessage } from '../../meteor-methods/messages/sendFilesMessage';
import { executeSendMessage } from '../../meteor-methods/messages/sendMessage';
import { canAccessRoomAsync } from '../authorization/canAccessRoom';
import { SystemLogger } from '../logger/system';
import { FileUpload } from '../media/file-upload';

const STUCK_AFTER_MS = 10 * 60 * 1000;

const withoutUndefined = <T extends Record<string, unknown>>(value: T): T =>
	Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;

const loadUploads = async (record: IScheduledMessage): Promise<IUpload[]> =>
	Promise.all(
		record.files.map(async ({ fileId, fileName, description, fileContent }) => {
			const file = await Uploads.findOneByIdAndUserIdAndRoomId(fileId, record.uid, record.rid);
			if (!file) {
				throw new Error(`error-scheduled-file-missing: ${fileId}`);
			}
			file.description = description;
			if (fileName) {
				file.name = fileName;
			}
			if (fileContent) {
				file.content = fileContent;
			}
			return file;
		}),
	);

/**
 * Posts one claimed scheduled message as its author would have at the moment: the stored
 * payload is already encrypted when the room is, so this only replays what the client
 * prepared. Marks the record sent or failed; it never throws.
 */
export const deliverScheduledMessage = async (record: IScheduledMessage): Promise<void> => {
	try {
		// Room access checks read the author's roles, so the whole user minus secrets is needed.
		const user = await Users.findOneById(record.uid, { projection: { services: 0 } });
		if (!user?.active) {
			throw new Error('error-scheduled-author-inactive');
		}

		const room = await Rooms.findOneById(record.rid);
		if (
			!room ||
			!(await canAccessRoomAsync(room, user)) ||
			!(await Subscriptions.findOneByRoomIdAndUserId(record.rid, record.uid, { projection: { _id: 1 } }))
		) {
			throw new Error('error-scheduled-author-not-in-room');
		}

		const { _id, msg } = record.message;
		// The driver stores `undefined` as `null`, and a `tmid: null` hides a message from the room timeline.
		const payload = withoutUndefined(record.message);

		let sentMessageId = _id;
		if (record.files.length) {
			const sent = await sendFilesMessage(record.uid, {
				roomId: record.rid,
				files: await loadUploads(record),
				msgData: payload,
			});
			if (!sent) {
				throw new Error('error-scheduled-send-refused');
			}
			sentMessageId = sent._id;
			await Promise.all(record.files.map(({ fileId }) => Uploads.confirmTemporaryFile(fileId, record.uid)));
		} else {
			const sent = await executeSendMessage(record.uid, { ...payload, _id, rid: record.rid, msg });
			sentMessageId = sent?._id ?? _id;
		}

		await ScheduledMessages.markSent(record._id, sentMessageId);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		SystemLogger.warn({
			msg: 'Scheduled message could not be sent',
			scheduledMessageId: record._id,
			rid: record.rid,
			uid: record.uid,
			reason,
		});
		await ScheduledMessages.markFailed(record._id, reason);
	}
};

/** Sends every scheduled message whose time has come, one by one, each claimed atomically. */
export const dispatchDueScheduledMessages = async (): Promise<number> => {
	await ScheduledMessages.releaseStuck(new Date(Date.now() - STUCK_AFTER_MS));

	let sent = 0;
	for (;;) {
		const record = await ScheduledMessages.claimDue(new Date());
		if (!record) {
			return sent;
		}
		await deliverScheduledMessage(record);
		sent += 1;
	}
};

/** Removes the uploads a scheduled message reserved, when it is cancelled or they are dropped from it. */
export const discardScheduledFiles = async (files: IScheduledMessage['files']): Promise<void> => {
	for await (const { fileId } of files) {
		await FileUpload.getStore('Uploads')
			.deleteById(fileId)
			.catch((error: unknown) => SystemLogger.warn({ msg: 'Could not delete scheduled message upload', fileId, error }));
	}
};
