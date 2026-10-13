import type { IScheduledMessage, ScheduledMessageFile, ScheduledMessagePayload } from '@rocket.chat/core-typings';
import { ScheduledMessages, Subscriptions, Uploads } from '@rocket.chat/models';
import {
	ajv,
	validateBadRequestErrorResponse,
	validateForbiddenErrorResponse,
	validateUnauthorizedErrorResponse,
} from '@rocket.chat/rest-typings';
import { Meteor } from 'meteor/meteor';

import { canAccessRoomIdAsync } from '../../lib/authorization/canAccessRoom';
import { deliverScheduledMessage, discardScheduledFiles } from '../../lib/scheduledMessages/dispatchScheduledMessages';
import { settings } from '../../settings';
import type { ExtractRoutesFromAPI } from '../ApiClass';
import { API } from '../api';

const MIN_LEAD_MS = 30 * 1000;

const encryptedContentSchema = {
	type: 'object',
	properties: { algorithm: { type: 'string' }, ciphertext: { type: 'string' } },
	required: ['algorithm', 'ciphertext'],
	nullable: true,
};

const payloadSchema = {
	type: 'object',
	properties: {
		_id: { type: 'string', minLength: 1 },
		msg: { type: 'string' },
		tmid: { type: 'string', nullable: true },
		t: { type: 'string', enum: ['e2e'], nullable: true },
		content: encryptedContentSchema,
		e2eMentions: { type: 'object', nullable: true },
	},
	required: ['_id', 'msg'],
	additionalProperties: false,
};

const filesSchema = {
	type: 'array',
	items: {
		type: 'object',
		properties: {
			fileId: { type: 'string', minLength: 1 },
			fileName: { type: 'string', nullable: true },
			description: { type: 'string', nullable: true },
			fileContent: encryptedContentSchema,
		},
		required: ['fileId'],
		additionalProperties: false,
	},
};

const recordResponse = ajv.compile<{ scheduledMessage: IScheduledMessage }>({
	type: 'object',
	properties: { scheduledMessage: { type: 'object' }, success: { type: 'boolean', enum: [true] } },
	required: ['scheduledMessage', 'success'],
	additionalProperties: false,
});

const okResponse = ajv.compile<void>({
	type: 'object',
	properties: { success: { type: 'boolean', enum: [true] } },
	required: ['success'],
	additionalProperties: false,
});

const commonResponses = {
	400: validateBadRequestErrorResponse,
	401: validateUnauthorizedErrorResponse,
	403: validateForbiddenErrorResponse,
};

const ensureEnabled = () => {
	if (!settings.get<boolean>('ScheduledMessages_Enabled')) {
		throw new Meteor.Error('error-scheduled-messages-disabled', 'Scheduled messages are disabled');
	}
};

const parseScheduledAt = (value: string): Date => {
	const when = new Date(value);
	if (Number.isNaN(when.getTime())) {
		throw new Meteor.Error('error-invalid-date', 'Invalid date');
	}
	if (when.getTime() < Date.now() + MIN_LEAD_MS) {
		throw new Meteor.Error('error-scheduled-too-soon', 'The message must be scheduled at least 30 seconds ahead');
	}
	const maxDays = settings.get<number>('ScheduledMessages_MaxDays') || 30;
	if (when.getTime() > Date.now() + maxDays * 24 * 60 * 60 * 1000) {
		throw new Meteor.Error('error-scheduled-too-far', `The message cannot be scheduled more than ${maxDays} days ahead`);
	}
	return when;
};

/** Checks the uploads belong to the caller and the room, then keeps them past the temporary-upload expiry. */
const reserveFiles = async (files: ScheduledMessageFile[], uid: string, rid: string): Promise<void> => {
	for await (const { fileId } of files) {
		const upload = await Uploads.findOneByIdAndUserIdAndRoomId(fileId, uid, rid, { projection: { _id: 1 } });
		if (!upload) {
			throw new Meteor.Error('invalid-file', `Upload ${fileId} not found`);
		}
		await Uploads.confirmTemporaryFile(fileId, uid);
	}
};

const scheduledMessagesEndpoints = API.v1
	.post(
		'scheduledMessages.create',
		{
			authRequired: true,
			permissionsRequired: ['schedule-messages'],
			body: ajv.compile<{ rid: string; scheduledAt: string; message: ScheduledMessagePayload; files?: ScheduledMessageFile[] }>({
				type: 'object',
				properties: {
					rid: { type: 'string', minLength: 1 },
					scheduledAt: { type: 'string', minLength: 1 },
					message: payloadSchema,
					files: { ...filesSchema, nullable: true },
				},
				required: ['rid', 'scheduledAt', 'message'],
				additionalProperties: false,
			}),
			response: { 200: recordResponse, ...commonResponses },
		},
		async function action() {
			ensureEnabled();
			const { rid, scheduledAt, message, files = [] } = this.bodyParams;

			if (
				!(await canAccessRoomIdAsync(rid, this.userId)) ||
				!(await Subscriptions.findOneByRoomIdAndUserId(rid, this.userId, { projection: { _id: 1 } }))
			) {
				return API.v1.forbidden();
			}

			if (!message.msg && !message.content && files.length === 0) {
				throw new Meteor.Error('error-scheduled-empty', 'Nothing to send');
			}

			const maxPerUser = settings.get<number>('ScheduledMessages_MaxPerUser') || 50;
			if ((await ScheduledMessages.countPendingByUserId(this.userId)) >= maxPerUser) {
				throw new Meteor.Error('error-scheduled-limit', `You cannot have more than ${maxPerUser} scheduled messages`);
			}

			const when = parseScheduledAt(scheduledAt);
			await reserveFiles(files, this.userId, rid);

			const now = new Date();
			const record: Omit<IScheduledMessage, '_id'> = {
				rid,
				uid: this.userId,
				scheduledAt: when,
				status: 'pending',
				message,
				files,
				createdAt: now,
				_updatedAt: now,
			};
			const { insertedId } = await ScheduledMessages.insertOne(record);

			return API.v1.success({ scheduledMessage: { ...record, _id: insertedId } });
		},
	)
	.get(
		'scheduledMessages.list',
		{
			authRequired: true,
			permissionsRequired: ['schedule-messages'],
			query: ajv.compile<{ roomId: string }>({
				type: 'object',
				properties: { roomId: { type: 'string', minLength: 1 } },
				required: ['roomId'],
				additionalProperties: false,
			}),
			response: {
				200: ajv.compile<{ scheduledMessages: IScheduledMessage[] }>({
					type: 'object',
					properties: { scheduledMessages: { type: 'array', items: { type: 'object' } }, success: { type: 'boolean', enum: [true] } },
					required: ['scheduledMessages', 'success'],
					additionalProperties: false,
				}),
				...commonResponses,
			},
		},
		async function action() {
			const { roomId } = this.queryParams;
			if (!(await canAccessRoomIdAsync(roomId, this.userId))) {
				return API.v1.forbidden();
			}
			return API.v1.success({ scheduledMessages: await ScheduledMessages.findOwnByRoomId(this.userId, roomId).toArray() });
		},
	)
	.post(
		'scheduledMessages.update',
		{
			authRequired: true,
			permissionsRequired: ['schedule-messages'],
			body: ajv.compile<{ _id: string; scheduledAt?: string; message?: ScheduledMessagePayload; files?: ScheduledMessageFile[] }>({
				type: 'object',
				properties: {
					_id: { type: 'string', minLength: 1 },
					scheduledAt: { type: 'string', nullable: true },
					message: { ...payloadSchema, nullable: true },
					files: { ...filesSchema, nullable: true },
				},
				required: ['_id'],
				additionalProperties: false,
			}),
			response: { 200: recordResponse, ...commonResponses },
		},
		async function action() {
			ensureEnabled();
			const { _id, scheduledAt, message, files } = this.bodyParams;
			const record = await ScheduledMessages.findOneOwnById(_id, this.userId);

			if (!record) {
				return API.v1.forbidden();
			}
			if (record.status === 'sending' || record.status === 'sent') {
				throw new Meteor.Error('error-scheduled-already-sent', 'This message is already being sent');
			}

			const patch: Partial<IScheduledMessage> = { status: 'pending', _updatedAt: new Date() };

			if (scheduledAt) {
				patch.scheduledAt = parseScheduledAt(scheduledAt);
			}
			if (message) {
				patch.message = { ...message, _id: record.message._id };
			}
			if (files) {
				const kept = new Set(files.map((file) => file.fileId));
				await reserveFiles(
					files.filter((file) => !record.files.some((existing) => existing.fileId === file.fileId)),
					this.userId,
					record.rid,
				);
				await discardScheduledFiles(record.files.filter((existing) => !kept.has(existing.fileId)));
				patch.files = files;
			}

			await ScheduledMessages.updateOne({ _id }, { $set: patch, $unset: { error: 1 } });

			return API.v1.success({ scheduledMessage: { ...record, ...patch } });
		},
	)
	.post(
		'scheduledMessages.cancel',
		{
			authRequired: true,
			permissionsRequired: ['schedule-messages'],
			body: ajv.compile<{ _id: string }>({
				type: 'object',
				properties: { _id: { type: 'string', minLength: 1 } },
				required: ['_id'],
				additionalProperties: false,
			}),
			response: { 200: okResponse, ...commonResponses },
		},
		async function action() {
			const record = await ScheduledMessages.findOneOwnById(this.bodyParams._id, this.userId);
			if (!record) {
				return API.v1.forbidden();
			}
			if (record.status === 'sending') {
				throw new Meteor.Error('error-scheduled-already-sent', 'This message is already being sent');
			}

			await ScheduledMessages.deleteOne({ _id: record._id });
			if (record.status !== 'sent') {
				await discardScheduledFiles(record.files);
			}

			return API.v1.success();
		},
	)
	.post(
		'scheduledMessages.sendNow',
		{
			authRequired: true,
			permissionsRequired: ['schedule-messages'],
			body: ajv.compile<{ _id: string }>({
				type: 'object',
				properties: { _id: { type: 'string', minLength: 1 } },
				required: ['_id'],
				additionalProperties: false,
			}),
			response: { 200: recordResponse, ...commonResponses },
		},
		async function action() {
			ensureEnabled();
			const own = await ScheduledMessages.findOneOwnById(this.bodyParams._id, this.userId);
			if (!own) {
				return API.v1.forbidden();
			}

			const claimed = await ScheduledMessages.claimById(own._id);
			if (!claimed) {
				throw new Meteor.Error('error-scheduled-already-sent', 'This message is already being sent');
			}

			await deliverScheduledMessage(claimed);
			const result = await ScheduledMessages.findOneById(own._id);

			return API.v1.success({ scheduledMessage: result ?? claimed });
		},
	);

export type ScheduledMessagesEndpoints = ExtractRoutesFromAPI<typeof scheduledMessagesEndpoints>;

declare module '@rocket.chat/rest-typings' {
	// eslint-disable-next-line @typescript-eslint/naming-convention, @typescript-eslint/no-empty-interface
	interface Endpoints extends ScheduledMessagesEndpoints {}
}
