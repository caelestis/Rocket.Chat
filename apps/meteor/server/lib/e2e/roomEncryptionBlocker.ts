import type { IRoom } from '@rocket.chat/core-typings';
import { isRoomFederated } from '@rocket.chat/core-typings';

export type RoomEncryptionBlocker = 'public-room' | 'federated' | 'no-member-with-key';

/**
 * Why an administrator cannot turn end-to-end encryption on in a room, or `undefined` when they can.
 * A room nobody holds a key for is refused because nobody could create or receive its room key.
 */
export const roomEncryptionBlocker = (room: Pick<IRoom, 't' | 'federated'>, membersWithKeys: number): RoomEncryptionBlocker | undefined => {
	if (room.t === 'c') {
		return 'public-room';
	}

	if (isRoomFederated(room)) {
		return 'federated';
	}

	if (membersWithKeys === 0) {
		return 'no-member-with-key';
	}

	return undefined;
};
