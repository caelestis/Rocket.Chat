import type { FileAttachmentProps } from '@rocket.chat/core-typings';
import type { StreamControllerRef } from '@rocket.chat/mock-providers';
import { mockAppRoot } from '@rocket.chat/mock-providers';
import { act, renderHook, waitFor } from '@testing-library/react';

import { useQuotedHistoryFile } from './useQuotedHistoryFile';
import { createFakeSubscription } from '../../../tests/mocks/data';
import { Subscriptions } from '../../stores';
import { e2e } from '../e2ee';

jest.mock('../e2ee', () => ({ e2e: { getInstanceByRoomId: jest.fn() } }));
jest.mock('../../views/room/hooks/useE2EEState', () => ({ useE2EEState: () => 'READY' }));

const original: FileAttachmentProps = { type: 'file', title: 'old.txt', fileId: 'original', title_link: '/file-upload/original/old.txt' };
const oldRoomKeys = [{ e2eKeyId: 'history-1', E2EKey: 'wrapped', ts: new Date(0) }];
const copy = {
	_id: 'copy',
	rid: 'source',
	sourceId: 'original',
	path: '/file-upload/copy/hash',
	content: { algorithm: 'rc.v2.aes-sha2', kid: 'history-1', iv: 'iv', ciphertext: 'sealed' },
};

const renderQuote = (resolve: jest.Mock) => {
	const stream: StreamControllerRef<'notify-room'> = {};
	const refreshOldRoomKeys = jest.fn();
	const decryptContent = jest.fn().mockResolvedValue({
		_id: copy._id,
		name: 'original.txt',
		type: 'text/plain',
		encryption: { iv: 'iv', key: { kty: 'oct' } },
	});
	(e2e.getInstanceByRoomId as jest.Mock).mockResolvedValue({ refreshOldRoomKeys, decryptContent });
	const wrapper = mockAppRoot()
		.withJohnDoe()
		.withStream('notify-room', stream)
		.withEndpoint('POST', '/v1/e2e.resolveHistoryFiles', resolve)
		.build();
	const { result } = renderHook(() => useQuotedHistoryFile('original', original), { wrapper });
	return { result, stream, refreshOldRoomKeys, decryptContent };
};

describe('useQuotedHistoryFile', () => {
	afterEach(() => {
		act(() => {
			Subscriptions.state.remove(() => true);
		});
		jest.clearAllMocks();
	});

	it('updates a visible forward on completion in its source room and releases the subscription', async () => {
		Subscriptions.state.store(createFakeSubscription({ rid: copy.rid, oldRoomKeys }));
		const resolve = jest
			.fn()
			.mockResolvedValueOnce({ files: [], watchRoom: copy.rid })
			.mockResolvedValue({ files: [copy] });
		const { result, stream, refreshOldRoomKeys, decryptContent } = renderQuote(resolve);
		await waitFor(() => expect(stream.controller?.has('source/messagesImported')).toBe(true));
		expect(result.current).toBe(original);
		act(() => stream.controller?.emit('source/messagesImported', [null]));
		await waitFor(() => expect(result.current.title_link).toMatch(/^\/file-decrypt\/file-upload\/copy\/hash\?key=/));
		expect(result.current.title).toBe('original.txt');
		expect(e2e.getInstanceByRoomId).toHaveBeenCalledWith(copy.rid);
		expect(refreshOldRoomKeys).toHaveBeenCalledWith(oldRoomKeys);
		expect(decryptContent).toHaveBeenCalledWith({ _id: copy._id, content: copy.content });
		expect(stream.controller?.has('source/messagesImported')).toBe(false);
		expect(original.title_link).toBe('/file-upload/original/old.txt');
	});

	it('waits for the source subscription and stops exposing the replacement after leaving the room', async () => {
		const resolve = jest.fn().mockResolvedValue({ files: [copy] });
		const { result, decryptContent } = renderQuote(resolve);
		await waitFor(() => expect(resolve).toHaveBeenCalledTimes(1));
		const sub = createFakeSubscription({ rid: copy.rid, oldRoomKeys: [{ ...oldRoomKeys[0], e2eKeyId: 'history-other' }] });
		act(() => {
			Subscriptions.state.store(sub);
		});
		expect(result.current).toBe(original);
		expect(decryptContent).not.toHaveBeenCalled();
		act(() => {
			Subscriptions.state.store({ ...sub, oldRoomKeys });
		});
		await waitFor(() => expect(result.current.fileId).toBe(copy._id));
		act(() => {
			Subscriptions.state.remove((sub) => sub.rid === copy.rid);
		});
		await waitFor(() => expect(result.current).toBe(original));
	});
});
