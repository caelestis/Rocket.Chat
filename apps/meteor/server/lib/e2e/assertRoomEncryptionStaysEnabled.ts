import { ClientSafeError } from '@rocket.chat/core-services';
import type { IRoom } from '@rocket.chat/core-typings';

import { settings } from '../../settings';

/**
 * With the workspace lock on, an encrypted room stays encrypted: nobody, whatever their
 * role, turns encryption off or makes the room public, where encryption does not apply.
 */
export const assertRoomEncryptionStaysEnabled = (
	room: Pick<IRoom, 'encrypted'>,
	next: { encrypted?: boolean; type?: IRoom['t'] },
): void => {
	if (!room.encrypted || !settings.get<boolean>('E2E_Enable') || !settings.get<boolean>('E2E_Prevent_Disabling_Encryption')) {
		return;
	}

	if (next.encrypted === false || next.type === 'c') {
		throw new ClientSafeError('error-encryption-cannot-be-disabled', 'Workspace policy does not allow turning encryption off in a room', {
			action: 'Change_Room_Encrypted',
		});
	}
};
