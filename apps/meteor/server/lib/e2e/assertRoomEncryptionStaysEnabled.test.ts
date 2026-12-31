import { beforeEach, describe, it } from 'node:test';

import { expect } from 'chai';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

const settingsGet = sinon.stub();

const { assertRoomEncryptionStaysEnabled } = proxyquire.noCallThru().load('./assertRoomEncryptionStaysEnabled', {
	'../../settings': { settings: { get: settingsGet } },
});

const withSettings = (values: Record<string, boolean>) => settingsGet.callsFake((key: string) => values[key]);

describe('assertRoomEncryptionStaysEnabled', () => {
	beforeEach(() => {
		settingsGet.reset();
		withSettings({ E2E_Enable: true, E2E_Prevent_Disabling_Encryption: true });
	});

	it('refuses to turn encryption off in an encrypted room', () => {
		expect(() => assertRoomEncryptionStaysEnabled({ encrypted: true }, { encrypted: false }))
			.to.throw()
			.with.property('error', 'error-encryption-cannot-be-disabled');
	});

	// The room model stores every value but `true` as "off", and `rooms.saveRoomSettings` lets `null` through.
	it('refuses every value the room would store as off, not only false', () => {
		for (const encrypted of [null, undefined, '', 0]) {
			expect(() => assertRoomEncryptionStaysEnabled({ encrypted: true }, { encrypted }), `encrypted: ${JSON.stringify(encrypted)}`)
				.to.throw()
				.with.property('error', 'error-encryption-cannot-be-disabled');
		}
	});

	it('refuses to make an encrypted room public', () => {
		expect(() => assertRoomEncryptionStaysEnabled({ encrypted: true }, { type: 'c' }))
			.to.throw()
			.with.property('error', 'error-encryption-cannot-be-disabled');
	});

	it('lets encryption be turned on and an encrypted room stay private', () => {
		expect(() => assertRoomEncryptionStaysEnabled({ encrypted: false }, { encrypted: true })).not.to.throw();
		expect(() => assertRoomEncryptionStaysEnabled({ encrypted: true }, { encrypted: true })).not.to.throw();
		expect(() => assertRoomEncryptionStaysEnabled({ encrypted: true }, { type: 'p' })).not.to.throw();
	});

	it('leaves rooms that are not encrypted alone', () => {
		expect(() => assertRoomEncryptionStaysEnabled({}, { encrypted: false })).not.to.throw();
		expect(() => assertRoomEncryptionStaysEnabled({ encrypted: false }, { type: 'c' })).not.to.throw();
	});

	it('does nothing while the lock or encryption itself is off', () => {
		withSettings({ E2E_Enable: true, E2E_Prevent_Disabling_Encryption: false });
		expect(() => assertRoomEncryptionStaysEnabled({ encrypted: true }, { encrypted: false })).not.to.throw();

		withSettings({ E2E_Enable: false, E2E_Prevent_Disabling_Encryption: true });
		expect(() => assertRoomEncryptionStaysEnabled({ encrypted: true }, { encrypted: false })).not.to.throw();
	});
});
