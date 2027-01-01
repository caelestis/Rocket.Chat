import type { Serialized } from '@rocket.chat/core-typings';
import type { OperationResult } from '@rocket.chat/rest-typings';

export type EncryptedRoomsPage = Serialized<OperationResult<'GET', '/v1/e2e.encryptedRooms'>>;

export type EncryptedRoom = EncryptedRoomsPage['rooms'][number];

/** The last time the server encrypted the history of a room. */
export type HistoryEncryptionRun = NonNullable<EncryptedRoom['history']>;

export type EncryptedRoomsSortField = 'name' | 'lm';

export const isHistoryBeingEncrypted = ({ history }: Pick<EncryptedRoom, 'history'>): boolean =>
	history?.status === 'queued' || history?.status === 'running';

/** A run that stopped before it was through leaves work behind even when no message is in the clear any more. */
const didLastRunStopShort = ({ history }: Pick<EncryptedRoom, 'history'>): boolean =>
	history?.status === 'failed' || history?.status === 'interrupted';

/** Whether an administrator can start encrypting the history of the room now, and the run would have something to do. */
export const canEncryptHistory = (
	room: Pick<EncryptedRoom, 'blocker' | 'history' | 'hasPlaintextHistory' | 'needsPreviewRefresh'>,
): boolean =>
	!room.blocker && !isHistoryBeingEncrypted(room) && (room.hasPlaintextHistory || !!room.needsPreviewRefresh || didLastRunStopShort(room));
