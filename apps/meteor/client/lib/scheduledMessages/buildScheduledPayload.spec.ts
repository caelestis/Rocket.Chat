import type { IRoom } from '@rocket.chat/core-typings';

import { buildScheduledPayload } from './buildScheduledPayload';
import type { ChatAPI } from '../chats/ChatAPI';
import { e2e } from '../e2ee';
import { onClientBeforeSendMessage } from '../onClientBeforeSendMessage';

jest.mock('../e2ee', () => ({ e2e: { getInstanceByRoomId: jest.fn() } }));
jest.mock('../onClientBeforeSendMessage', () => ({ onClientBeforeSendMessage: jest.fn() }));
jest.mock('../getURL', () => ({ getURL: (path: string) => path }));
jest.mock('../../../app/utils/lib/i18n', () => ({ t: (key: string) => key }));
jest.mock('../chats/flows/processMessageUploads', () => ({
	getEncryptedContent: jest.fn(async (_uploads: unknown, _room: unknown, msg: string) => ({
		algorithm: 'rc.v2.aes-sha2',
		ciphertext: `content:${msg}`,
		iv: 'i',
		kid: 'k',
	})),
}));

const mockedInstance = jest.mocked(e2e.getInstanceByRoomId);
const mockedBeforeSend = jest.mocked(onClientBeforeSendMessage);

const room = { _id: 'rid' } as IRoom;

const createChat = ({ text = '', uploads = [] as unknown[], quoted = [] as unknown[] } = {}) =>
	({
		composer: { text, uploads: { get: () => uploads }, quotedMessages: { get: () => quoted } },
		data: {
			composeMessage: jest.fn(async (msg: string) => ({ _id: 'mid', rid: 'rid', msg: `${quoted.length ? '[ ](link)\n' : ''}${msg}` })),
		},
	}) as unknown as ChatAPI;

const plainUpload = { id: 'f1', url: '/u/f1', percentage: 100, file: new File(['x'], 'a.txt', { type: 'text/plain' }), altText: 'cap' };
const encryptedUpload = {
	...plainUpload,
	encryptedFile: { file: new File(['x'], 'h'), key: {}, iv: 'iv', type: 'text/plain', hash: 'h' },
	metadataForEncryption: { name: 'a.txt', type: 'text/plain' },
};

beforeEach(() => {
	jest.clearAllMocks();
	mockedInstance.mockResolvedValue(null);
	mockedBeforeSend.mockImplementation(async (message) => message);
});

describe('buildScheduledPayload', () => {
	it('refuses an empty composer and unfinished uploads', async () => {
		await expect(buildScheduledPayload(createChat(), room)).rejects.toThrow('Scheduled_message_empty');
		await expect(buildScheduledPayload(createChat({ text: 'hi', uploads: [{ ...plainUpload, url: undefined }] }), room)).rejects.toThrow(
			'Scheduled_message_uploads_pending',
		);
	});

	it('runs plain text with its quotes through the send hooks', async () => {
		const draft = await buildScheduledPayload(createChat({ text: 'hello', quoted: [{ _id: 'q' }] }), room);

		expect(mockedBeforeSend).toHaveBeenCalledWith(expect.objectContaining({ rid: 'rid', msg: '[ ](link)\nhello' }));
		expect(draft).toEqual({ message: { _id: 'mid', msg: '[ ](link)\nhello', tmid: undefined }, files: [] });
	});

	it('keeps what the hooks encrypted and strips the client-only flag', async () => {
		// The real hook strips `msg` from an encrypted message, whatever its declared type says.
		mockedBeforeSend.mockImplementation((async ({ _id, rid, tmid }: { _id: string; rid: string; tmid?: string }) => ({
			_id,
			rid,
			tmid,
			t: 'e2e',
			e2e: 'pending',
			content: { algorithm: 'rc.v2.aes-sha2', ciphertext: 'c', iv: 'i', kid: 'k' },
			e2eMentions: { e2eUserMentions: [], e2eChannelMentions: [] },
		})) as never);

		const draft = await buildScheduledPayload(createChat({ text: 'secret' }), room);

		expect(draft.message).toEqual({
			_id: 'mid',
			msg: '',
			tmid: undefined,
			t: 'e2e',
			content: expect.objectContaining({ ciphertext: 'c' }),
			e2eMentions: { e2eUserMentions: [], e2eChannelMentions: [] },
		});
		expect(draft.message).not.toHaveProperty('e2e');
	});

	it('describes plain uploads by name and caption', async () => {
		const draft = await buildScheduledPayload(createChat({ text: 'see file', uploads: [plainUpload] }), room);

		expect(draft.files).toEqual([{ fileId: 'f1', fileName: 'a.txt', description: 'cap' }]);
		expect(draft.message.msg).toBe('see file');
	});

	it('packs encrypted uploads the way the multi-file confirm does', async () => {
		mockedInstance.mockResolvedValue({
			shouldConvertSentMessages: async () => true,
			encryptMessageContent: jest.fn(async (meta: { name: string }) => ({
				algorithm: 'rc.v2.aes-sha2',
				ciphertext: `meta:${meta.name}`,
				iv: 'i',
				kid: 'k',
			})),
		} as never);

		const draft = await buildScheduledPayload(createChat({ text: 'see file', uploads: [encryptedUpload] }), room);

		expect(draft.message).toEqual({
			_id: 'mid',
			tmid: undefined,
			t: 'e2e',
			msg: '',
			content: expect.objectContaining({ ciphertext: 'content:see file' }),
		});
		expect(draft.files).toEqual([{ fileId: 'f1', fileContent: expect.objectContaining({ ciphertext: 'meta:a.txt' }) }]);
		expect(mockedBeforeSend).not.toHaveBeenCalled();
	});
});
