import type { IRoom } from '@rocket.chat/core-typings';
import { E2EHistoryEncryptions } from '@rocket.chat/models';

import { encryptRoomHistory } from './encryptRoomHistory';
import { SIGN_OF_LIFE_INTERVAL_MS } from './runLiveness';
import { SystemLogger } from '../../logger/system';

const waiting: IRoom['_id'][] = [];

let working = false;

const run = async (rid: IRoom['_id']): Promise<void> => {
	try {
		await encryptRoomHistory(rid);
	} catch (err) {
		SystemLogger.error({ msg: 'Encrypting the history of a room failed', rid, err });
		await E2EHistoryEncryptions.finishByRoomId(rid, 'failed', err instanceof Error ? err.message : String(err)).catch((error) =>
			SystemLogger.error({ msg: 'Could not record that encrypting the history of a room failed', rid, err: error }),
		);
	}
};

const work = async (): Promise<void> => {
	if (working) {
		return;
	}
	working = true;

	let current: IRoom['_id'] | undefined;
	const signOfLife = setInterval(() => {
		void E2EHistoryEncryptions.keepAliveByRoomIds(current ? [current, ...waiting] : waiting);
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
export const queueHistoryEncryption = (rid: IRoom['_id']): void => {
	waiting.push(rid);
	void work();
};
