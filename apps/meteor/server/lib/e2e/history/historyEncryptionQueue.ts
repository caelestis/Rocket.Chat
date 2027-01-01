import type { IE2EHistoryEncryption, IRoom } from '@rocket.chat/core-typings';
import { E2EHistoryEncryptions } from '@rocket.chat/models';

import { encryptRoomHistory } from './encryptRoomHistory';
import { SIGN_OF_LIFE_INTERVAL_MS } from './runLiveness';
import { SystemLogger } from '../../logger/system';

type QueuedRun = Pick<IE2EHistoryEncryption, '_id' | 'runId'>;

const waiting: QueuedRun[] = [];

let working = false;

const run = async ({ _id: rid, runId }: QueuedRun): Promise<void> => {
	try {
		await encryptRoomHistory(rid, runId);
	} catch (err) {
		SystemLogger.error({ msg: 'Encrypting the history of a room failed', rid, err });
		await E2EHistoryEncryptions.finishByRoomId(rid, 'failed', runId, err instanceof Error ? err.message : String(err)).catch((error) =>
			SystemLogger.error({ msg: 'Could not record that encrypting the history of a room failed', rid, err: error }),
		);
	}
};

const work = async (): Promise<void> => {
	if (working) {
		return;
	}
	working = true;

	let current: QueuedRun | undefined;
	const signOfLife = setInterval(() => {
		if (current) {
			void E2EHistoryEncryptions.keepAliveByRoomIds([current, ...waiting]).catch((err) =>
				SystemLogger.error({ msg: 'Could not refresh history encryption runs', err }),
			);
		}
	}, SIGN_OF_LIFE_INTERVAL_MS);

	try {
		while ((current = waiting.shift())) {
			await run(current);
		}
	} finally {
		clearInterval(signOfLife);
		working = false;
	}
};

/**
 * Lines a room up to have its history encrypted. Rooms are done one at a time, in this
 * process, so a workspace is never slowed down by more than one room's worth of work.
 */
export const queueHistoryEncryption = (rid: IRoom['_id'], runId: string): void => {
	waiting.push({ _id: rid, runId });
	void work();
};
