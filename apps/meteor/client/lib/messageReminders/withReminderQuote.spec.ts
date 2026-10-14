import type { IE2EEMessage, IMessage } from '@rocket.chat/core-typings';

import { withReminderQuote } from './withReminderQuote';

const base = {
	_id: 'm1',
	rid: 'r1',
	msg: 'hello http://localhost:3000/group/x?msg=1',
	ts: new Date(),
	u: { _id: 'u1', username: 'bot' },
	_updatedAt: new Date(),
} as IMessage;

describe('withReminderQuote', () => {
	it('leaves ordinary messages alone', async () => {
		const parse = jest.fn();
		expect(await withReminderQuote(base, parse)).toBe(base);
		expect(parse).not.toHaveBeenCalled();
	});

	it('builds the quote for a reminder without one', async () => {
		const reminder = { ...base, bot: { i: 'message-reminder' } };
		const parse = jest.fn(async (message: IE2EEMessage) => ({ ...message, attachments: [{ text: 'quoted', message_link: 'x' }] }));
		const result = await withReminderQuote(reminder, parse);
		expect(parse).toHaveBeenCalledTimes(1);
		expect(result.attachments).toHaveLength(1);
	});

	it('keeps a reminder that already carries a quote', async () => {
		const reminder = { ...base, bot: { i: 'message-reminder' }, attachments: [{ text: 'quoted', message_link: 'x' }] } as IMessage;
		const parse = jest.fn();
		expect(await withReminderQuote(reminder, parse)).toBe(reminder);
		expect(parse).not.toHaveBeenCalled();
	});

	it('falls back to the bare message when quoting fails', async () => {
		const reminder = { ...base, bot: { i: 'message-reminder' } };
		const parse = jest.fn(async () => {
			throw new Error('offline');
		});
		expect(await withReminderQuote(reminder, parse)).toBe(reminder);
	});
});
