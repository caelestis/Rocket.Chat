import type { IE2EEPinnedMessage } from '@rocket.chat/core-typings';

import * as Aes from './crypto/aes';
import { e2e } from './rocketchat.e2e';
import { E2ERoom } from './rocketchat.e2e.room';
import { createFakeMessage, createFakeSubscription } from '../../../tests/mocks/data';
import { Messages, Subscriptions } from '../../stores';
import { sdk } from '../SDKClient';

jest.mock('./crypto/aes');
jest.mock('../../../client/lib/SDKClient', () => ({
	sdk: { rest: { get: jest.fn(), post: jest.fn() } },
}));
jest.mock('../../../rocketchat.info', () => ({
	Info: { version: '8.7.0' },
}));

class FakeResponse {
	constructor(
		private readonly body: unknown,
		public readonly status = 400,
	) {}

	clone() {
		return this;
	}

	async json() {
		return this.body;
	}
}
(global as any).Response = FakeResponse;

const makeRoom = () => new E2ERoom('user-1', { _id: 'room-1', t: 'p', encrypted: true } as any);

describe('E2ERoom.createGroupKey', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		(Aes.generate as jest.Mock).mockResolvedValue('group-key');
		(Aes.exportJwk as jest.Mock).mockResolvedValue({ k: 'jwk' });
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('should discard the local key and not distribute it when it loses the race', async () => {
		(sdk.rest.post as jest.Mock).mockRejectedValueOnce(
			new (global as any).Response({ success: false, errorType: 'error-room-e2e-key-already-exists' }),
		);

		const e2eRoom = makeRoom();
		const result = await e2eRoom.createGroupKey();

		expect(result).toBe(false);
		expect(e2eRoom.groupSessionKey).toBeNull();
		expect(e2eRoom.keyID).toBeUndefined();
		expect(sdk.rest.post).toHaveBeenCalledTimes(1); // only setRoomKeyID was called
		expect(sdk.rest.post).toHaveBeenCalledWith('/v1/e2e.setRoomKeyID', { rid: e2eRoom.roomId, keyID: expect.any(String) });
	});

	it('should return true and distribute the key when it wins the race', async () => {
		(sdk.rest.post as jest.Mock).mockResolvedValue({});
		jest.spyOn(E2ERoom.prototype as any, 'encryptGroupKeyForParticipant').mockResolvedValue('mykey');
		const encryptForOthersSpy = jest.spyOn(E2ERoom.prototype as any, 'encryptKeyForOtherParticipants').mockResolvedValue(undefined);

		const e2eRoom = makeRoom();
		const result = await e2eRoom.createGroupKey();

		expect(result).toBe(true);
		expect(e2eRoom.groupSessionKey).not.toBeNull();

		expect(sdk.rest.post).toHaveBeenCalledWith('/v1/e2e.setRoomKeyID', {
			rid: e2eRoom.roomId,
			keyID: expect.any(String),
		});
		expect(sdk.rest.post).toHaveBeenCalledWith('/v1/e2e.updateGroupKey', {
			rid: e2eRoom.roomId,
			uid: e2eRoom.userId,
			key: 'mykey',
		});

		expect(encryptForOthersSpy).toHaveBeenCalledTimes(1);
		expect(sdk.rest.post).toHaveBeenCalledTimes(2); // both setRoomKeyID and updateGroupKey are called
	});
});

describe('E2ERoom.decryptSubscription', () => {
	it('should store the decrypted last message so the room list shows it', async () => {
		const e2eRoom = makeRoom();
		jest.spyOn(e2eRoom, 'decrypt').mockResolvedValue({ msg: 'hello' });
		const lastMessage = createFakeMessage({
			rid: 'room-1',
			t: 'e2e',
			msg: '',
			content: { algorithm: 'rc.v1.aes-sha2', ciphertext: 'encrypted' },
		});
		Subscriptions.state.store(createFakeSubscription({ _id: 'subscription-1', rid: 'room-1', lastMessage }));
		const stored = Subscriptions.state.get('subscription-1');

		await e2eRoom.decryptSubscription();

		expect(Subscriptions.state.get('subscription-1')).not.toBe(stored);
		expect(Subscriptions.state.get('subscription-1')?.lastMessage).toMatchObject({ msg: 'hello', e2e: 'done' });
	});
});

describe('E2ERoom.shareMissingHistoryKeys', () => {
	afterEach(() => {
		Subscriptions.state.remove(() => true);
		jest.restoreAllMocks();
	});

	it('sends only missing history keys and leaves the current key alone', async () => {
		const room = makeRoom();
		const oldRoomKeys = ['group-1', 'history-1', 'history-2'].map((e2eKeyId) => ({ e2eKeyId, ts: new Date(), E2EKey: 'wrapped' }));
		Subscriptions.state.remove(() => true);
		Subscriptions.state.store(createFakeSubscription({ _id: 'sub', rid: room.roomId, oldRoomKeys }));
		(sdk.rest.get as jest.Mock)
			.mockResolvedValueOnce({ users: [{ _id: 'bob', publicKey: 'public', missing: ['history-2'] }], next: 'bob' })
			.mockResolvedValueOnce({ users: [] });
		const post = (sdk.rest.post as jest.Mock).mockClear().mockResolvedValue({ added: 1 });
		const unwrap = jest.spyOn(room, 'exportOldRoomKeys').mockResolvedValue(oldRoomKeys.slice(1));
		const wrap = jest.spyOn(room, 'encryptOldKeysForParticipant').mockResolvedValue([{ ...oldRoomKeys[2], E2EKey: 'for-bob' }]);
		await room.shareMissingHistoryKeys();
		expect(unwrap).toHaveBeenCalledWith(oldRoomKeys.slice(1));
		expect(wrap).toHaveBeenCalledWith('public', [oldRoomKeys[2]]);
		expect(post).toHaveBeenCalledTimes(1);
		expect(post).toHaveBeenCalledWith('/v1/e2e.provideHistoryKeys', {
			rid: room.roomId,
			uid: 'bob',
			publicKey: 'public',
			keys: [{ e2eKeyId: 'history-2', E2EKey: 'for-bob' }],
		});
		expect(sdk.rest.get).toHaveBeenLastCalledWith('/v1/e2e.historyKeyRecipients', { rid: room.roomId, after: 'bob' });
	});
});

describe('E2ERoom.refreshOldRoomKeys', () => {
	const oldKey = (e2eKeyId: string) => ({ e2eKeyId, ts: new Date(0), E2EKey: `wrapped-${e2eKeyId}` });

	const makeReadyRoom = () => {
		const e2eRoom = makeRoom();
		const decryptOldRoomKeys = jest.spyOn(e2eRoom, 'decryptOldRoomKeys').mockResolvedValue(undefined);
		return { e2eRoom, decryptOldRoomKeys };
	};

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('should read the old keys again when the subscription gained a key', async () => {
		const { e2eRoom, decryptOldRoomKeys } = makeReadyRoom();
		e2eRoom.oldKeys = [{ e2eKeyId: 'k1', ts: new Date(0), E2EKey: null }];

		await e2eRoom.refreshOldRoomKeys([oldKey('k1'), oldKey('history-1')]);

		expect(decryptOldRoomKeys).toHaveBeenCalledTimes(1);
	});

	it('should not read the keys when the room has read every old key of the subscription', async () => {
		const { e2eRoom, decryptOldRoomKeys } = makeReadyRoom();
		e2eRoom.oldKeys = [{ e2eKeyId: 'k1', ts: new Date(0), E2EKey: null }];

		await e2eRoom.refreshOldRoomKeys([oldKey('k1')]);
		await e2eRoom.refreshOldRoomKeys(undefined);

		expect(decryptOldRoomKeys).not.toHaveBeenCalled();
	});

	it('should not read the keys twice when the subscription changes again before the first reading is over', async () => {
		const { e2eRoom, decryptOldRoomKeys } = makeReadyRoom();

		await Promise.all([e2eRoom.refreshOldRoomKeys([oldKey('history-1')]), e2eRoom.refreshOldRoomKeys([oldKey('history-1')])]);

		expect(decryptOldRoomKeys).toHaveBeenCalledTimes(1);
	});

	it('reads the newest subscription when a second key arrives during the first read', async () => {
		const room = makeRoom();
		const first = oldKey('history-1');
		const second = oldKey('history-2');
		Subscriptions.state.remove(() => true);
		const sub = createFakeSubscription({ _id: 'history-sub', rid: room.roomId, oldRoomKeys: [first] });
		Subscriptions.state.store(sub);
		const gate = Promise.withResolvers<void>();
		jest.spyOn(room, 'decryptSessionKey').mockImplementation(async () => {
			await gate.promise;
			return {} as Aes.Key;
		});
		const reading = room.refreshOldRoomKeys([first]);
		Subscriptions.state.store({ ...sub, oldRoomKeys: [first, second] });
		const updated = room.refreshOldRoomKeys([first, second]);
		gate.resolve();
		await Promise.all([reading, updated]);
		expect(room.oldKeys?.map(({ e2eKeyId }) => e2eKeyId)).toEqual(['history-1', 'history-2']);
		Subscriptions.state.remove(() => true);
	});
});

describe('E2ERoom, messages the server encrypted under a history key', () => {
	const oldKey = (e2eKeyId: string) => ({ e2eKeyId, ts: new Date(0), E2EKey: `wrapped-${e2eKeyId}` });
	const heldKey = (e2eKeyId: string) => ({ e2eKeyId, ts: new Date(0), E2EKey: 'key' as any });
	const content = (kid: string) => ({ algorithm: 'rc.v2.aes-sha2' as const, kid, iv: 'iv', ciphertext: 'encrypted' });
	const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

	const historyMessage = (kid: string) => createFakeMessage({ rid: 'room-1', t: 'e2e', e2e: 'pending', msg: '', content: content(kid) });

	/** The notice a room shows when a message is pinned; it carries the pinned message, encrypted. */
	const pinnedNotice = (kid: string) =>
		createFakeMessage<IE2EEPinnedMessage>({
			rid: 'room-1',
			t: 'message_pinned_e2e',
			msg: '',
			attachments: [{ text: '', content: content(kid) }] as IE2EEPinnedMessage['attachments'],
		});

	/** A room that receives the key `kid` the next time it reads its old keys. */
	const makeRoomAboutToReceive = (kid: string) => {
		const e2eRoom = makeRoom();
		e2eRoom.oldKeys = [];
		const decrypt = jest.spyOn(e2eRoom, 'decrypt').mockResolvedValue({ msg: 'old text' });
		jest.spyOn(e2eRoom, 'decryptOldRoomKeys').mockImplementation(async () => {
			e2eRoom.oldKeys = [heldKey(kid)];
		});
		jest.spyOn(e2e, 'getInstanceByRoomId').mockResolvedValue(e2eRoom);
		return { e2eRoom, decrypt };
	};

	/** Records every time the message store is followed, with what ends it. */
	const followedMessageStore = () => {
		const stops: jest.Mock[] = [];
		const subscribe = Messages.use.subscribe.bind(Messages.use);
		jest.spyOn(Messages.use, 'subscribe').mockImplementation((listener) => {
			const stop = jest.fn(subscribe(listener));
			stops.push(stop);
			return stop;
		});
		return stops;
	};

	afterEach(() => {
		jest.useRealTimers();
		jest.restoreAllMocks();
		Messages.state.remove(() => true);
	});

	it('should leave the message as it came while the room has not received its key', async () => {
		const { e2eRoom, decrypt } = makeRoomAboutToReceive('history-1');
		const message = historyMessage('history-1');

		expect(await e2eRoom.decryptMessage(message)).toBe(message);
		expect(decrypt).not.toHaveBeenCalled();
	});

	it('should read the message when the room holds its key', async () => {
		const { e2eRoom } = makeRoomAboutToReceive('history-1');
		e2eRoom.oldKeys = [heldKey('history-1')];

		expect(await e2eRoom.decryptMessage(historyMessage('history-1'))).toMatchObject({ msg: 'old text', e2e: 'done' });
	});

	it('should keep reading at once a message under any other key the room does not know', async () => {
		const { e2eRoom } = makeRoomAboutToReceive('history-1');

		expect(await e2eRoom.decryptMessage(historyMessage('some-room-key'))).toMatchObject({ msg: 'old text', e2e: 'done' });
	});

	it('should read at once a message under a history key the member could not open', async () => {
		const { e2eRoom } = makeRoomAboutToReceive('history-1');
		e2eRoom.oldKeys = [{ e2eKeyId: 'history-1', ts: new Date(0), E2EKey: null }];

		expect(await e2eRoom.decryptMessage(historyMessage('history-1'))).toMatchObject({ e2e: 'done' });
	});

	it('should read the message that waited once its key arrives', async () => {
		const { e2eRoom } = makeRoomAboutToReceive('history-1');
		const stops = followedMessageStore();
		const message = historyMessage('history-1');
		Messages.state.store(await e2eRoom.decryptMessage(message));

		await e2eRoom.refreshOldRoomKeys([oldKey('history-1')]);

		expect(Messages.state.get(message._id)).toMatchObject({ msg: 'old text', e2e: 'done' });
		expect(stops).toHaveLength(0);
	});

	it('should read a message that reaches the message store only after its key arrived', async () => {
		const { e2eRoom } = makeRoomAboutToReceive('history-1');
		const message = historyMessage('history-1');
		const waiting = await e2eRoom.decryptMessage(message);
		await e2eRoom.refreshOldRoomKeys([oldKey('history-1')]);

		Messages.state.store(waiting);
		await settled();

		expect(Messages.state.get(message._id)).toMatchObject({ msg: 'old text', e2e: 'done' });
	});

	it('waits for the incoming version when the store still contains an older copy of the same message', async () => {
		const { e2eRoom, decrypt } = makeRoomAboutToReceive('history-1');
		const message = historyMessage('history-1');
		Messages.state.store(createFakeMessage({ _id: message._id, rid: message.rid, msg: 'older plaintext' }));
		const waiting = await e2eRoom.decryptMessage(message);
		await e2eRoom.refreshOldRoomKeys([oldKey('history-1')]);
		Messages.state.store({ ...message, content: { ...content('history-1'), iv: 'different version' } });
		await settled();
		expect(decrypt).not.toHaveBeenCalled();

		Messages.state.store(waiting);
		await settled();
		expect(Messages.state.get(message._id)).toMatchObject({ msg: 'old text', e2e: 'done' });
	});

	it('should follow the message store only while a message whose key arrived is still expected there', async () => {
		const { e2eRoom } = makeRoomAboutToReceive('history-1');
		const stops = followedMessageStore();
		const waiting = await e2eRoom.decryptMessage(historyMessage('history-1'));

		await e2eRoom.refreshOldRoomKeys([oldKey('history-1')]);
		await e2eRoom.refreshOldRoomKeys([oldKey('history-1')]);

		expect(stops).toHaveLength(1);
		expect(stops[0]).not.toHaveBeenCalled();

		Messages.state.store(waiting);
		await settled();

		expect(stops[0]).toHaveBeenCalledTimes(1);
	});

	it('should stop expecting a message that has not reached the message store a minute after its key arrived', async () => {
		jest.useFakeTimers();
		const { e2eRoom, decrypt } = makeRoomAboutToReceive('history-1');
		const stops = followedMessageStore();
		const message = historyMessage('history-1');
		const waiting = await e2eRoom.decryptMessage(message);
		await e2eRoom.refreshOldRoomKeys([oldKey('history-1')]);

		await jest.advanceTimersByTimeAsync(59 * 1000);
		expect(stops[0]).not.toHaveBeenCalled();

		await jest.advanceTimersByTimeAsync(1000);
		expect(stops[0]).toHaveBeenCalledTimes(1);

		Messages.state.store(waiting);
		await jest.advanceTimersByTimeAsync(0);

		expect(Messages.state.get(message._id)).toBe(message);
		expect(decrypt).not.toHaveBeenCalled();
		expect(stops).toHaveLength(1);
	});

	it('should leave alone the messages that wait for a key the room still lacks', async () => {
		const { e2eRoom, decrypt } = makeRoomAboutToReceive('history-1');
		const stops = followedMessageStore();
		const message = historyMessage('history-2');
		Messages.state.store(await e2eRoom.decryptMessage(message));

		await e2eRoom.refreshOldRoomKeys([oldKey('history-1')]);

		expect(Messages.state.get(message._id)).toBe(message);
		expect(decrypt).not.toHaveBeenCalled();
		expect(stops).toHaveLength(0);
	});

	it('should keep the newer copy of a message that changed while it was being read', async () => {
		const { e2eRoom, decrypt } = makeRoomAboutToReceive('history-1');
		const message = historyMessage('history-1');
		Messages.state.store(await e2eRoom.decryptMessage(message));
		const newer = { ...message, msg: 'edited', e2e: 'done' as const };
		decrypt.mockImplementation(async () => {
			Messages.state.store(newer);
			return { msg: 'old text' };
		});

		await e2eRoom.refreshOldRoomKeys([oldKey('history-1')]);

		expect(Messages.state.get(message._id)).toBe(newer);
	});

	it('should leave a pinned-message notice as it came while the room has not received its key', async () => {
		const { decrypt } = makeRoomAboutToReceive('history-1');
		const notice = pinnedNotice('history-1');

		expect(await e2e.decryptPinnedMessage(notice)).toBe(notice);
		expect(notice.attachments[0].text).toBe('');
		expect(decrypt).not.toHaveBeenCalled();
	});

	it('should read the pinned-message notice that waited once its key arrives', async () => {
		const { e2eRoom } = makeRoomAboutToReceive('history-1');
		const notice = pinnedNotice('history-1');
		Messages.state.store(await e2e.decryptPinnedMessage(notice));

		await e2eRoom.refreshOldRoomKeys([oldKey('history-1')]);

		expect(Messages.state.get(notice._id)).not.toBe(notice);
		expect(Messages.state.get(notice._id)?.attachments?.[0]).toMatchObject({ text: 'old text' });
	});
});
