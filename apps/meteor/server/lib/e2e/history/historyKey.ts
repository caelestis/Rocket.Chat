import { createCipheriv, randomUUID, webcrypto } from 'node:crypto';
import type { Transform } from 'node:stream';

import { toE2EHistoryKeyId } from '@rocket.chat/core-typings';
import type { EncryptedContent } from '@rocket.chat/core-typings';
import EJSON from 'ejson';

const { subtle } = webcrypto;

/**
 * A key the server makes to encrypt messages that were stored in the clear. Members receive it
 * as one more old room key, so their clients decrypt this history with no change. The server
 * keeps it only while the room is being encrypted and never learns the key of new messages.
 */
export type HistoryKey = {
	kid: string;
	key: webcrypto.CryptoKey;
	/** The form in which clients exchange room keys. */
	exported: string;
};

/** The first 96 bits of a `rc.v2.aes-sha2` payload; AES-GCM must never see one twice under the same key. */
const IV_LENGTH = 12;

export const generateHistoryKey = async (): Promise<HistoryKey> => {
	const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);

	return {
		kid: toE2EHistoryKeyId(randomUUID()),
		key,
		exported: JSON.stringify(await subtle.exportKey('jwk', key)),
	};
};

/** The history key as only the owner of `publicKey` can read it, in the format of `subscription.oldRoomKeys[].E2EKey`. */
export const wrapHistoryKeyFor = async (historyKey: HistoryKey, publicKey: string): Promise<string> => {
	const recipient = await subtle.importKey('jwk', JSON.parse(publicKey), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
	const wrapped = await subtle.encrypt({ name: 'RSA-OAEP' }, recipient, Buffer.from(historyKey.exported, 'latin1'));

	return historyKey.kid + Buffer.from(wrapped).toString('base64');
};

export const encryptContent = async (
	historyKey: HistoryKey,
	payload: Record<string, unknown>,
): Promise<Extract<EncryptedContent, { algorithm: 'rc.v2.aes-sha2' }>> => {
	const iv = webcrypto.getRandomValues(new Uint8Array(IV_LENGTH));
	const ciphertext = await subtle.encrypt({ name: 'AES-GCM', iv }, historyKey.key, new TextEncoder().encode(EJSON.stringify(payload)));

	return {
		algorithm: 'rc.v2.aes-sha2',
		kid: historyKey.kid,
		iv: Buffer.from(iv).toString('base64'),
		ciphertext: Buffer.from(ciphertext).toString('base64'),
	};
};

export type FileCipher = {
	/** Encrypts the bytes of the file that go through it. */
	stream: Transform;
	/** Travels inside the encrypted message, next to the link to the file. */
	encryption: { key: webcrypto.JsonWebKey; iv: string };
};

/** A key and a counter of its own for one file, as a client makes them before it uploads an encrypted file. */
export const createFileCipher = async (): Promise<FileCipher> => {
	const key = await subtle.generateKey({ name: 'AES-CTR', length: 256 }, true, ['encrypt', 'decrypt']);
	const counter = webcrypto.getRandomValues(new Uint8Array(16));
	// Clients do not agree on how much of the counter counts blocks. One that starts far from the end of its low half reads the same to all of them, whatever the size of the file.
	counter[8] = 0;

	return {
		stream: createCipheriv('aes-256-ctr', Buffer.from(await subtle.exportKey('raw', key)), counter),
		encryption: { key: await subtle.exportKey('jwk', key), iv: Buffer.from(counter).toString('base64') },
	};
};
