import type { IE2EHistoryEncryption } from '@rocket.chat/core-typings';

/** How long a run may give no sign of life before it counts as lost with the server that held it. */
const SILENCE_BEFORE_LOST_MS = 2 * 60 * 1000;

/** How often a live run must give a sign of life to never be taken for a lost one. */
export const SIGN_OF_LIFE_INTERVAL_MS = 15 * 1000;

export const lostRunsLastSeenBefore = (now: Date): Date => new Date(now.getTime() - SILENCE_BEFORE_LOST_MS);

export const isRunLost = ({ status, aliveAt }: Pick<IE2EHistoryEncryption, 'status' | 'aliveAt'>, now: Date): boolean =>
	(status === 'queued' || status === 'running') && aliveAt < lostRunsLastSeenBefore(now);
