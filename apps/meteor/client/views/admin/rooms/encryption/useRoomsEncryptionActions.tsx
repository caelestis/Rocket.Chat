import type { Serialized } from '@rocket.chat/core-typings';
import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import type { OperationResult } from '@rocket.chat/rest-typings';
import { useEndpoint, useSetModal, useToastMessageDispatch } from '@rocket.chat/ui-contexts';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import EnableRoomsEncryptionModal from './EnableRoomsEncryptionModal';
import EncryptRoomsHistoryModal from './EncryptRoomsHistoryModal';
import { getRoomDisplayName } from './listedRoom';
import type { ListedRoom } from './listedRoom';
import { roomsQueryKeys } from '../../../../lib/queryKeys';

type SkipReason =
	| Serialized<OperationResult<'POST', '/v1/e2e.enableRoomsEncryption'>>['skipped'][number]['reason']
	| Serialized<OperationResult<'POST', '/v1/e2e.encryptRoomsHistory'>>['skipped'][number]['reason'];

const SKIP_REASON_MESSAGES = {
	'public-room': 'Encryption_skipped_public_rooms',
	'no-member-with-key': 'Encryption_skipped_no_member_with_key',
	'federated': 'Encryption_skipped_federated',
	'room-not-found': 'Encryption_skipped_room_not_found',
	'already-encrypted': 'Encryption_skipped_already_encrypted',
	'already-running': 'Encryption_skipped_history_already_running',
} as const satisfies Record<SkipReason, string>;

/** Skipped because what was asked for is already so; nothing for the administrator to do about it. */
const isAlreadyAsAsked = (reason: SkipReason): boolean => reason === 'already-encrypted' || reason === 'already-running';

const countByReason = (skipped: { reason: SkipReason }[]): Map<SkipReason, number> => {
	const counts = new Map<SkipReason, number>();
	for (const { reason } of skipped) {
		counts.set(reason, (counts.get(reason) ?? 0) + 1);
	}
	return counts;
};

type UseRoomsEncryptionActionsOptions = {
	rooms: ListedRoom[] | undefined;
	/** Called once the server answered, whether it succeeded or not */
	onSettled: () => void;
};

type EncryptHistoryOptions = {
	/** `true` for rooms that are not encrypted yet: the confirmation then also tells what turning encryption on brings */
	enablesEncryption?: boolean;
};

/**
 * What an administrator can do to the rooms of the room encryption lists. Each action asks for
 * confirmation, reports what the server did and what it skipped, and reloads the lists.
 */
export const useRoomsEncryptionActions = ({ rooms, onSettled }: UseRoomsEncryptionActionsOptions) => {
	const { t } = useTranslation();
	const setModal = useSetModal();
	const dispatchToastMessage = useToastMessageDispatch();
	const queryClient = useQueryClient();
	const enableRoomsEncryption = useEndpoint('POST', '/v1/e2e.enableRoomsEncryption');
	const encryptRoomsHistory = useEndpoint('POST', '/v1/e2e.encryptRoomsHistory');

	const namesOf = (rids: string[]) => {
		const names = new Map(rooms?.map((room) => [room._id, getRoomDisplayName(room)]));
		return rids.map((rid) => names.get(rid) || rid);
	};

	const closeModal = useStableCallback(() => setModal(null));

	const reportSkipped = (skipped: { reason: SkipReason }[]) => {
		for (const [reason, skippedCount] of countByReason(skipped)) {
			dispatchToastMessage({
				type: isAlreadyAsAsked(reason) ? 'info' : 'warning',
				message: t(SKIP_REASON_MESSAGES[reason], { skippedCount }),
			});
		}
	};

	const settle = async (request: () => Promise<void>) => {
		try {
			await request();
		} catch (error) {
			dispatchToastMessage({ type: 'error', message: error });
		} finally {
			closeModal();
			onSettled();
			void queryClient.invalidateQueries({ queryKey: roomsQueryKeys.adminUnencryptedList() });
			void queryClient.invalidateQueries({ queryKey: roomsQueryKeys.adminEncryptedList() });
		}
	};

	const enableEncryption = useStableCallback((rids: string[]) => {
		const handleConfirm = () =>
			settle(async () => {
				const { enabled, skipped } = await enableRoomsEncryption({ rids });

				if (enabled.length > 0) {
					dispatchToastMessage({ type: 'success', message: t('Encryption_enabled_in_rooms', { enabledCount: enabled.length }) });
				}

				reportSkipped(skipped);
			});

		setModal(<EnableRoomsEncryptionModal roomNames={namesOf(rids)} onConfirm={handleConfirm} onCancel={closeModal} />);
	});

	const encryptHistory = useStableCallback((rids: string[], { enablesEncryption = false }: EncryptHistoryOptions = {}) => {
		const handleConfirm = () =>
			settle(async () => {
				const { started, skipped } = await encryptRoomsHistory({ rids });

				if (started.length > 0) {
					dispatchToastMessage({ type: 'success', message: t('History_encryption_started_in_rooms', { startedCount: started.length }) });
				}

				reportSkipped(skipped);
			});

		setModal(
			<EncryptRoomsHistoryModal
				rids={rids}
				roomNames={namesOf(rids)}
				enablesEncryption={enablesEncryption}
				onConfirm={handleConfirm}
				onCancel={closeModal}
			/>,
		);
	});

	return { enableEncryption, encryptHistory };
};
