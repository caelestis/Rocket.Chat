import { describe, it } from 'node:test';

import { expect } from 'chai';

import { roomEncryptionBlocker } from './roomEncryptionBlocker';

describe('roomEncryptionBlocker', () => {
	it('lets a private room or a direct message with a key holder be encrypted', () => {
		expect(roomEncryptionBlocker({ t: 'p' }, 1)).to.be.undefined;
		expect(roomEncryptionBlocker({ t: 'd' }, 2)).to.be.undefined;
	});

	it('blocks a public channel whoever is in it', () => {
		expect(roomEncryptionBlocker({ t: 'c' }, 5)).to.equal('public-room');
	});

	it('blocks a federated room', () => {
		expect(roomEncryptionBlocker({ t: 'p', federated: true }, 5)).to.equal('federated');
	});

	it('blocks a room where nobody could receive the room key', () => {
		expect(roomEncryptionBlocker({ t: 'p' }, 0)).to.equal('no-member-with-key');
	});
});
