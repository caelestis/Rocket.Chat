import type { IMessage } from '@rocket.chat/core-typings';

import type { ChatAPI } from './ChatAPI';
import { deleteMessages, planMessageDeletion } from './deleteMessages';

const message = (id: string, own = true) => ({ _id: id, rid: 'rid', msg: id, u: { _id: own ? 'me' : 'other' } }) as unknown as IMessage;

const createChat = () => {
	const data = {
		canDeleteMessage: jest.fn(async (m: IMessage) => m.u._id === 'me'),
		deleteMessage: jest.fn(async (m: IMessage) => {
			if (m._id === 'boom') {
				throw new Error('error-not-allowed');
			}
		}),
	};
	return { chat: { data } as unknown as ChatAPI, data };
};

describe('planMessageDeletion', () => {
	it('separates deletable messages from the ones the rules forbid', async () => {
		const { chat } = createChat();

		const plan = await planMessageDeletion(chat, [message('a'), message('b', false), message('c')]);

		expect(plan.deletable.map((m) => m._id)).toEqual(['a', 'c']);
		expect(plan.skipped.map((m) => m._id)).toEqual(['b']);
	});
});

describe('deleteMessages', () => {
	it('deletes each message and counts failures without stopping', async () => {
		const { chat, data } = createChat();

		await expect(deleteMessages(chat, [message('a'), message('boom'), message('c')])).resolves.toEqual({ deleted: 2, failed: 1 });
		expect(data.deleteMessage).toHaveBeenCalledTimes(3);
	});
});
