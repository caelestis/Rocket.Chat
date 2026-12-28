import type { IMessage, IRoom } from '@rocket.chat/core-typings';
import { renderHook } from '@testing-library/react';

import { useEncryptedMessageSearch } from './useEncryptedMessageSearch';
import { useEncryptedSearchStore } from '../../../../../lib/e2ee/search/encryptedSearchStore';

const live = new Map<string, IMessage>();

jest.mock('../../../../../stores', () => ({
	Messages: { use: (selector: (state: { records: Map<string, IMessage> }) => unknown) => selector({ records: live }) },
}));

const room = { _id: 'rid', t: 'p' } as IRoom;
const message = (id: string, msg: string, minute: number) =>
	({ _id: id, rid: 'rid', msg, ts: new Date(Date.UTC(2026, 0, 1, 10, minute)) }) as unknown as IMessage;

describe('useEncryptedMessageSearch', () => {
	beforeEach(() => {
		live.clear();
		useEncryptedSearchStore.setState({
			byRoom: {
				rid: {
					status: 'ready',
					loaded: 3,
					messages: [message('a', 'deploy friday', 1), message('b', 'friday again', 2), message('c', 'unrelated', 3)],
				},
			},
		});
	});

	it('finds matches in the loaded history, newest first, up to the limit', () => {
		const { result } = renderHook(() => useEncryptedMessageSearch({ room, searchText: 'friday', limit: 1 }));

		expect(result.current.data.map(({ _id }) => _id)).toEqual(['b']);
		expect(result.current.isSuccess).toBe(true);
	});

	it('hands back the same list when a larger limit has nothing more to add', () => {
		const { result, rerender } = renderHook(({ limit }) => useEncryptedMessageSearch({ room, searchText: 'friday', limit }), {
			initialProps: { limit: 10 },
		});
		const first = result.current.data;

		rerender({ limit: 20 });

		expect(result.current.data).toBe(first);
		expect(first).toHaveLength(2);
	});

	it('includes what the open room already holds decrypted', () => {
		live.set('d', message('d', 'friday is here', 4));

		const { result } = renderHook(() => useEncryptedMessageSearch({ room, searchText: 'friday', limit: 10 }));

		expect(result.current.data.map(({ _id }) => _id)).toEqual(['d', 'b', 'a']);
	});
});
