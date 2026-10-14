import type { IMessageReminder, MessageReminderDelivery, MessageReminderGroup } from '@rocket.chat/core-typings';
import { MessageReminders, Messages, Rooms } from '@rocket.chat/models';
import {
	ajv,
	ajvQuery,
	validateBadRequestErrorResponse,
	validateForbiddenErrorResponse,
	validateUnauthorizedErrorResponse,
} from '@rocket.chat/rest-typings';
import { Meteor } from 'meteor/meteor';

import { canAccessRoomIdAsync } from '../../lib/authorization/canAccessRoom';
import { settings } from '../../settings';
import type { ExtractRoutesFromAPI } from '../ApiClass';
import { API } from '../api';

const MIN_LEAD_MS = 30 * 1000;

const deliverySchema = {
	type: 'object',
	properties: {
		rid: { type: 'string', minLength: 1 },
		content: {
			type: 'object',
			properties: { algorithm: { type: 'string' }, ciphertext: { type: 'string' } },
			required: ['algorithm', 'ciphertext'],
		},
	},
	required: ['rid', 'content'],
	additionalProperties: false,
	nullable: true,
};

/** The encrypted note may only land in the caller's own DM with the bot. */
const checkDelivery = async (delivery: MessageReminderDelivery, uid: string): Promise<void> => {
	const room = await Rooms.findOneById(delivery.rid, { projection: { t: 1, uids: 1 } });
	if (!room || room.t !== 'd' || !room.uids?.includes(uid) || !room.uids.includes('rocket.cat')) {
		throw new Meteor.Error('error-invalid-delivery-room', 'Reminders can only be delivered to your direct messages with the bot');
	}
};

const recordResponse = ajv.compile<{ reminder: IMessageReminder }>({
	type: 'object',
	properties: { reminder: { type: 'object' }, success: { type: 'boolean', enum: [true] } },
	required: ['reminder', 'success'],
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
	if (!settings.get<boolean>('MessageReminders_Enabled')) {
		throw new Meteor.Error('error-message-reminders-disabled', 'Message reminders are disabled');
	}
};

const parseRemindAt = (value: string): Date => {
	const when = new Date(value);
	if (Number.isNaN(when.getTime())) {
		throw new Meteor.Error('error-invalid-date', 'Invalid date');
	}
	if (when.getTime() < Date.now() + MIN_LEAD_MS) {
		throw new Meteor.Error('error-reminder-too-soon', 'The reminder must be at least 30 seconds ahead');
	}
	const maxDays = settings.get<number>('MessageReminders_MaxDays') || 365;
	if (when.getTime() > Date.now() + maxDays * 24 * 60 * 60 * 1000) {
		throw new Meteor.Error('error-reminder-too-far', `The reminder cannot be more than ${maxDays} days ahead`);
	}
	return when;
};

const messageRemindersEndpoints = API.v1
	.post(
		'messageReminders.create',
		{
			authRequired: true,
			body: ajv.compile<{ mid: string; remindAt: string; delivery?: MessageReminderDelivery }>({
				type: 'object',
				properties: {
					mid: { type: 'string', minLength: 1 },
					remindAt: { type: 'string', minLength: 1 },
					delivery: deliverySchema,
				},
				required: ['mid', 'remindAt'],
				additionalProperties: false,
			}),
			response: { 200: recordResponse, ...commonResponses },
		},
		async function action() {
			ensureEnabled();
			const { mid, remindAt, delivery } = this.bodyParams;

			const message = await Messages.findOneById(mid, { projection: { _id: 1, rid: 1 } });
			if (!message || !(await canAccessRoomIdAsync(message.rid, this.userId))) {
				return API.v1.forbidden();
			}
			if (delivery) {
				await checkDelivery(delivery, this.userId);
			}

			const maxPerUser = settings.get<number>('MessageReminders_MaxPerUser') || 100;
			if ((await MessageReminders.countPendingByUserId(this.userId)) >= maxPerUser) {
				throw new Meteor.Error('error-reminder-limit', `You cannot have more than ${maxPerUser} pending reminders`);
			}

			const when = parseRemindAt(remindAt);
			const now = new Date();

			// One pending reminder per message: setting it again just moves it.
			const existing = await MessageReminders.findOneOwnPendingByMessageId(this.userId, mid);
			if (existing) {
				const patch = { remindAt: when, _updatedAt: now, ...(delivery && { delivery }) };
				await MessageReminders.updateOne({ _id: existing._id }, { $set: patch });
				return API.v1.success({ reminder: { ...existing, ...patch } });
			}

			const record: Omit<IMessageReminder, '_id'> = {
				uid: this.userId,
				rid: message.rid,
				mid,
				remindAt: when,
				status: 'pending',
				...(delivery && { delivery }),
				createdAt: now,
				_updatedAt: now,
			};
			const { insertedId } = await MessageReminders.insertOne(record);

			return API.v1.success({ reminder: { ...record, _id: insertedId } });
		},
	)
	.get(
		'messageReminders.list',
		{
			authRequired: true,
			query: ajvQuery.compile<{ roomId?: string; group?: MessageReminderGroup; offset?: number; count?: number }>({
				type: 'object',
				properties: {
					roomId: { type: 'string', minLength: 1, nullable: true },
					group: { type: 'string', enum: ['active', 'completed'], nullable: true },
					offset: { type: 'integer', minimum: 0, nullable: true },
					count: { type: 'integer', minimum: 1, maximum: 100, nullable: true },
				},
				additionalProperties: false,
			}),
			response: {
				200: ajv.compile<{ reminders: IMessageReminder[]; count: number; offset: number; total: number }>({
					type: 'object',
					properties: {
						reminders: { type: 'array', items: { type: 'object' } },
						count: { type: 'integer' },
						offset: { type: 'integer' },
						total: { type: 'integer' },
						success: { type: 'boolean', enum: [true] },
					},
					required: ['reminders', 'count', 'offset', 'total', 'success'],
					additionalProperties: false,
				}),
				...commonResponses,
			},
		},
		async function action() {
			const { roomId, group = 'active', offset = 0, count = 20 } = this.queryParams;
			if (roomId && !(await canAccessRoomIdAsync(roomId, this.userId))) {
				return API.v1.forbidden();
			}
			const [reminders, total] = await Promise.all([
				MessageReminders.findOwnByGroup(this.userId, group, { rid: roomId, skip: offset, limit: count }).toArray(),
				MessageReminders.countOwnByGroup(this.userId, group, roomId),
			]);
			return API.v1.success({ reminders, count: reminders.length, offset, total });
		},
	)
	.post(
		'messageReminders.update',
		{
			authRequired: true,
			body: ajv.compile<{ _id: string; remindAt: string }>({
				type: 'object',
				properties: {
					_id: { type: 'string', minLength: 1 },
					remindAt: { type: 'string', minLength: 1 },
				},
				required: ['_id', 'remindAt'],
				additionalProperties: false,
			}),
			response: { 200: recordResponse, ...commonResponses },
		},
		async function action() {
			ensureEnabled();
			const { _id, remindAt } = this.bodyParams;
			const record = await MessageReminders.findOneOwnById(_id, this.userId);

			if (!record) {
				return API.v1.forbidden();
			}
			if (record.status === 'sending') {
				throw new Meteor.Error('error-reminder-already-sent', 'This reminder is being delivered');
			}

			// A delivered reminder can be armed again; it simply fires once more.
			const patch: Partial<IMessageReminder> = { status: 'pending', remindAt: parseRemindAt(remindAt), _updatedAt: new Date() };
			await MessageReminders.updateOne({ _id }, { $set: patch, $unset: { error: 1, sentAt: 1, doneAt: 1, doneBy: 1 } });

			return API.v1.success({ reminder: { ...record, ...patch } });
		},
	)
	.post(
		'messageReminders.cancel',
		{
			authRequired: true,
			body: ajv.compile<{ _id: string }>({
				type: 'object',
				properties: { _id: { type: 'string', minLength: 1 } },
				required: ['_id'],
				additionalProperties: false,
			}),
			response: { 200: okResponse, ...commonResponses },
		},
		async function action() {
			const record = await MessageReminders.findOneOwnById(this.bodyParams._id, this.userId);
			if (!record) {
				return API.v1.forbidden();
			}
			if (record.status === 'sending') {
				throw new Meteor.Error('error-reminder-already-sent', 'This reminder is being delivered');
			}

			await MessageReminders.deleteOne({ _id: record._id });

			return API.v1.success();
		},
	);

const idBody = ajv.compile<{ _id: string }>({
	type: 'object',
	properties: { _id: { type: 'string', minLength: 1 } },
	required: ['_id'],
	additionalProperties: false,
});

const messageReminderStateEndpoints = API.v1
	.post(
		'messageReminders.complete',
		{ authRequired: true, body: idBody, response: { 200: okResponse, ...commonResponses } },
		async function action() {
			const record = await MessageReminders.findOneOwnById(this.bodyParams._id, this.userId);
			if (!record) {
				return API.v1.forbidden();
			}
			await MessageReminders.markDone(record._id, 'mark');
			return API.v1.success();
		},
	)
	.post(
		'messageReminders.hide',
		{ authRequired: true, body: idBody, response: { 200: okResponse, ...commonResponses } },
		async function action() {
			const record = await MessageReminders.findOneOwnById(this.bodyParams._id, this.userId);
			if (!record) {
				return API.v1.forbidden();
			}
			// From "in progress" hiding only completes it; from "completed" it leaves every list.
			await (record.doneAt ? MessageReminders.hide(record._id) : MessageReminders.markDone(record._id, 'hide'));
			return API.v1.success();
		},
	)
	.post(
		'messageReminders.reopen',
		{ authRequired: true, body: idBody, response: { 200: okResponse, ...commonResponses } },
		async function action() {
			const record = await MessageReminders.findOneOwnById(this.bodyParams._id, this.userId);
			if (!record) {
				return API.v1.forbidden();
			}
			await MessageReminders.reopen(record._id);
			return API.v1.success();
		},
	);

export type MessageRemindersEndpoints = ExtractRoutesFromAPI<typeof messageRemindersEndpoints>;
export type MessageReminderStateEndpoints = ExtractRoutesFromAPI<typeof messageReminderStateEndpoints>;

declare module '@rocket.chat/rest-typings' {
	// eslint-disable-next-line @typescript-eslint/naming-convention
	interface Endpoints extends MessageRemindersEndpoints, MessageReminderStateEndpoints {}
}
