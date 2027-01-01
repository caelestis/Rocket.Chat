import { randomUUID } from 'node:crypto';

import type { IRoom, IUser } from '@rocket.chat/core-typings';
import { E2EHistoryEncryptions, Messages } from '@rocket.chat/models';

import { queueHistoryEncryption } from './historyEncryptionQueue';
import { lostRunsLastSeenBefore } from './runLiveness';
import { notifyOnRoomChangedById } from '../../notifyListener';
import { saveRoomEncrypted } from '../../rooms/settings/saveRoomEncrypted';
import { assertEncryptionIsAvailable, findEncryptionCandidates } from '../encryptionCandidates';
import { roomEncryptionBlocker } from '../roomEncryptionBlocker';
import type { RoomEncryptionBlocker } from '../roomEncryptionBlocker';

export const countRoomsHistoryFiles = async (rids: string[]): Promise<number> => {
	assertEncryptionIsAvailable('countRoomsHistoryFiles');
	const candidates = await findEncryptionCandidates([...new Set(rids)]);
	const rooms = [...candidates.values()].filter((room) => !roomEncryptionBlocker(room, room.membersWithKeys));
	const { files } = await Messages.countHistoryFilesByRoomIds(rooms.map(({ _id }) => _id));
	return files;
};

export type HistoryEncryptionSkipReason = RoomEncryptionBlocker | 'room-not-found' | 'already-running';

export type StartRoomsHistoryEncryptionResult = {
	started: IRoom['_id'][];
	skipped: { rid: IRoom['_id']; reason: HistoryEncryptionSkipReason }[];
};

/**
 * Has the server encrypt what the given rooms store in the clear, on behalf of an administrator
 * who need not be a member. A room that is not encrypted yet becomes so at once, so that nothing
 * new is stored in the clear while it waits for its turn.
 */
export const startRoomsHistoryEncryption = async (rids: IRoom['_id'][], actor: IUser): Promise<StartRoomsHistoryEncryptionResult> => {
	assertEncryptionIsAvailable('startRoomsHistoryEncryption');

	const requested = [...new Set(rids)];
	const rooms = await findEncryptionCandidates(requested);

	const result: StartRoomsHistoryEncryptionResult = { started: [], skipped: [] };

	for (const rid of requested) {
		const room = rooms.get(rid);
		const reason = room ? roomEncryptionBlocker(room, room.membersWithKeys) : 'room-not-found';
		if (!room || reason) {
			result.skipped.push({ rid, reason: reason ?? 'room-not-found' });
			continue;
		}

		if (!room.encrypted) {
			const { modifiedCount } = await saveRoomEncrypted(rid, true, actor);
			if (modifiedCount) {
				void notifyOnRoomChangedById(rid);
			}
		}

		const now = new Date();
		const runId = randomUUID();
		const taken = await E2EHistoryEncryptions.startByRoomId(
			{
				_id: rid,
				runId,
				status: 'queued',
				startedAt: now,
				startedBy: { _id: actor._id, username: actor.username },
				aliveAt: now,
				total: 0,
				encrypted: 0,
				encryptedFiles: 0,
				skippedFiles: 0,
				recipients: 0,
			},
			lostRunsLastSeenBefore(now),
		);
		if (!taken) {
			result.skipped.push({ rid, reason: 'already-running' });
			continue;
		}

		queueHistoryEncryption(rid, runId);
		result.started.push(rid);
	}

	return result;
};
