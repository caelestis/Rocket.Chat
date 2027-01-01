import type { IRoom, IUser } from '@rocket.chat/core-typings';

import { assertEncryptionIsAvailable, findEncryptionCandidates } from './encryptionCandidates';
import type { EncryptionCandidate } from './encryptionCandidates';
import { roomEncryptionBlocker } from './roomEncryptionBlocker';
import type { RoomEncryptionBlocker } from './roomEncryptionBlocker';
import { notifyOnRoomChangedById } from '../notifyListener';
import { saveRoomEncrypted } from '../rooms/settings/saveRoomEncrypted';

export type RoomEncryptionSkipReason = RoomEncryptionBlocker | 'room-not-found' | 'already-encrypted';

export type EnableRoomsEncryptionResult = {
	enabled: IRoom['_id'][];
	skipped: { rid: IRoom['_id']; reason: RoomEncryptionSkipReason }[];
};

const skipReason = (room: EncryptionCandidate | undefined): RoomEncryptionSkipReason | undefined => {
	if (!room) {
		return 'room-not-found';
	}
	if (room.encrypted) {
		return 'already-encrypted';
	}
	return roomEncryptionBlocker(room, room.membersWithKeys);
};

/**
 * Turns end-to-end encryption on in the given rooms on behalf of an administrator who need not
 * be a member of them. A room that cannot be encrypted is reported back instead of failing the batch.
 */
export const enableRoomsEncryption = async (rids: IRoom['_id'][], actor: IUser): Promise<EnableRoomsEncryptionResult> => {
	assertEncryptionIsAvailable('enableRoomsEncryption');

	const requested = [...new Set(rids)];
	const rooms = await findEncryptionCandidates(requested);

	const result: EnableRoomsEncryptionResult = { enabled: [], skipped: [] };

	for (const rid of requested) {
		const reason = skipReason(rooms.get(rid));
		if (reason) {
			result.skipped.push({ rid, reason });
			continue;
		}

		const { modifiedCount } = await saveRoomEncrypted(rid, true, actor);
		if (!modifiedCount) {
			result.skipped.push({ rid, reason: 'already-encrypted' });
			continue;
		}
		void notifyOnRoomChangedById(rid);
		result.enabled.push(rid);
	}

	return result;
};
