import { finished } from 'node:stream/promises';
import { describe, it } from 'node:test';

import { Base64 } from '@rocket.chat/base64';
import { isE2EHistoryKeyId } from '@rocket.chat/core-typings';
import { expect } from 'chai';
import EJSON from 'ejson';

import { createFileCipher, encryptContent, generateHistoryKey, wrapHistoryKeyFor } from './historyKey';
import { Binary } from '../../../../client/lib/e2ee/binary';
import { decodeEncryptedContent } from '../../../../client/lib/e2ee/content';
import * as Aes from '../../../../client/lib/e2ee/crypto/aes';
import * as Rsa from '../../../../client/lib/e2ee/crypto/rsa';
import { PrefixedBase64 } from '../../../../client/lib/e2ee/prefixed';

/** What a web client does with an entry of `subscription.oldRoomKeys`: unwrap it with the member's private key. */
const unwrapLikeClient = async (wrapped: string, privateKey: Rsa.PrivateKey) => {
	const [kid, bytes] = PrefixedBase64.decode(wrapped);
	const exported = Binary.encode((await Rsa.decrypt(privateKey, bytes)).buffer);
	return { kid, key: await Aes.importKey(JSON.parse(exported)) };
};

/** What a web client does with `message.content`. */
const decryptLikeClient = async (content: Parameters<typeof decodeEncryptedContent>[0], key: Aes.Key) => {
	const { iv, ciphertext } = decodeEncryptedContent(content);
	return EJSON.parse(await Aes.decrypt(key, { iv, ciphertext }));
};

const member = async () => {
	const pair = await Rsa.generate();
	return { privateKey: pair.privateKey, publicKey: JSON.stringify(await Rsa.exportPublicKey(pair.publicKey)) };
};

describe('history key', () => {
	it('is told apart from a room key by its id', async () => {
		const { kid } = await generateHistoryKey();

		expect(isE2EHistoryKeyId(kid)).to.be.true;
		expect(isE2EHistoryKeyId(crypto.randomUUID())).to.be.false;
	});

	it('is different on every run', async () => {
		const [a, b] = await Promise.all([generateHistoryKey(), generateHistoryKey()]);

		expect(a.kid).to.not.equal(b.kid);
		expect(a.exported).to.not.equal(b.exported);
	});

	it('reaches a member the way a room key does, so the client can unwrap it', async () => {
		const historyKey = await generateHistoryKey();
		const { publicKey, privateKey } = await member();

		const wrapped = await wrapHistoryKeyFor(historyKey, publicKey);
		const { kid, key } = await unwrapLikeClient(wrapped, privateKey);

		expect(kid).to.equal(historyKey.kid);
		expect(key.algorithm).to.include({ name: 'AES-GCM', length: 256 });
	});

	it('cannot be unwrapped by another member key', async () => {
		const historyKey = await generateHistoryKey();
		const wrapped = await wrapHistoryKeyFor(historyKey, (await member()).publicKey);

		let failed = false;
		await unwrapLikeClient(wrapped, (await member()).privateKey).catch(() => {
			failed = true;
		});

		expect(failed).to.be.true;
	});

	it('refuses a public key that is not one', async () => {
		const historyKey = await generateHistoryKey();

		let failed = false;
		await wrapHistoryKeyFor(historyKey, 'not a key').catch(() => {
			failed = true;
		});

		expect(failed).to.be.true;
	});
});

describe('history content', () => {
	it('is read back by the client with the unwrapped key, dates and unicode included', async () => {
		const historyKey = await generateHistoryKey();
		const { publicKey, privateKey } = await member();
		const { key } = await unwrapLikeClient(await wrapHistoryKeyFor(historyKey, publicKey), privateKey);
		const payload = {
			msg: 'Привет, мир 🌍 **bold**',
			attachments: [{ text: 'quoted', ts: new Date('2026-01-02T03:04:05.678Z'), author_name: 'alice' }],
		};

		const content = await encryptContent(historyKey, payload);

		expect(content).to.include({ algorithm: 'rc.v2.aes-sha2', kid: historyKey.kid });
		expect(Base64.decode(content.iv)).to.have.lengthOf(12);
		expect(await decryptLikeClient(content, key)).to.deep.equal(payload);
	});

	it('never reuses an initialization vector', async () => {
		const historyKey = await generateHistoryKey();

		const ivs = await Promise.all(Array.from({ length: 50 }, async () => (await encryptContent(historyKey, { msg: 'same' })).iv));

		expect(new Set(ivs).size).to.equal(50);
	});
});

describe('history file', () => {
	/** What a web client does to open an encrypted attachment (`fetchDecryptedFiles`). */
	const decryptFileLikeClient = async ({ key, iv }: { key: JsonWebKey; iv: string }, data: Buffer) => {
		const cryptoKey = await crypto.subtle.importKey('jwk', key, { name: 'AES-CTR' }, false, ['decrypt']);
		return new Uint8Array(
			await crypto.subtle.decrypt({ name: 'AES-CTR', counter: Base64.decode(iv), length: 64 }, cryptoKey, new Uint8Array(data)),
		);
	};

	const encryptLikeServer = async (original: Buffer) => {
		const { stream, encryption } = await createFileCipher();
		const pieces: Buffer[] = [];
		stream.on('data', (piece: Buffer) => pieces.push(piece));
		// In pieces that do not line up with the cipher's blocks, as a store hands a file over.
		for (let from = 0; from < original.length; from += 1000) {
			stream.write(original.subarray(from, from + 1000));
		}
		stream.end();
		await finished(stream);

		return { encrypted: Buffer.concat(pieces), encryption };
	};

	it('is opened by the client with the key carried in the attachment', async () => {
		const original = Buffer.from(Array.from({ length: 70_000 }, (_, i) => i % 251));

		const { encrypted, encryption } = await encryptLikeServer(original);

		expect(encrypted).to.have.lengthOf(original.length);
		expect(encrypted.equals(original)).to.be.false;
		expect(Buffer.from(await decryptFileLikeClient(encryption, encrypted)).equals(original)).to.be.true;
	});

	it('uses a fresh key for every file', async () => {
		const [a, b] = await Promise.all([encryptLikeServer(Buffer.from('same')), encryptLikeServer(Buffer.from('same'))]);

		expect(a.encryption.key.k).to.not.equal(b.encryption.key.k);
		expect(a.encrypted.equals(b.encrypted)).to.be.false;
	});

	it('starts counting blocks where no file can make the count overflow, so that every client counts alike', async () => {
		const counters = await Promise.all(Array.from({ length: 40 }, async () => Base64.decode((await createFileCipher()).encryption.iv)));

		expect(counters.every((counter) => counter.length === 16 && counter[8] === 0)).to.be.true;
		expect(new Set(counters.map((counter) => Buffer.from(counter).toString('hex'))).size).to.equal(40);
	});
});
