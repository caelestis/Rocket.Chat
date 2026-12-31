import type { Serialized } from '@rocket.chat/core-typings';
import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import type { OperationResult } from '@rocket.chat/rest-typings';
import { useEndpoint, useSetModal, useToastMessageDispatch } from '@rocket.chat/ui-contexts';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import EnableRoomsEncryptionModal from './EnableRoomsEncryptionModal';
import { roomsQueryKeys } from '../../../../lib/queryKeys';

type SkipReason = Serialized<OperationResult<'POST', '/v1/e2e.enableRoomsEncryption'>>['skipped'][number]['reason'];

const SKIP_REASON_MESSAGES = {
	'public-room': 'Encryption_skipped_public_rooms',
	'no-member-with-key': 'Encryption_skipped_no_member_with_key',
	'federated': 'Encryption_skipped_federated',
	'room-not-found': 'Encryption_skipped_room_not_found',
	'already-encrypted': 'Encryption_skipped_already_encrypted',
} as const satisfies Record<SkipReason, string>;

/** Skipped because what was asked for is already so; nothing for the administrator to do about it. */
const isAlreadyAsAsked = (reason: SkipReason): boolean => reason === 'already-encrypted';

const countByReason = (skipped: { reason: SkipReason }[]): Map<SkipReason, number> => {
	const counts = new Map<SkipReason, number>();
	for (const { reason } of skipped) {
		counts.set(reason, (counts.get(reason) ?? 0) + 1);
	}
	return counts;
};

type UseRoomsEncryptionActionsOptions = {
	/** Called once the server answered, whether it succeeded or not */
	onSettled: () => void;
};

/**
 * What an administrator can do to the rooms of the room encryption lists. Each action asks for
 * confirmation, reports what the server did and what it skipped, and reloads the lists.
 */
export const useRoomsEncryptionActions = ({ onSettled }: UseRoomsEncryptionActionsOptions) => {
	const { t } = useTranslation();
	const setModal = useSetModal();
	const dispatchToastMessage = useToastMessageDispatch();
	const queryClient = useQueryClient();
	const enableRoomsEncryption = useEndpoint('POST', '/v1/e2e.enableRoomsEncryption');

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

		setModal(<EnableRoomsEncryptionModal roomsCount={rids.length} onConfirm={handleConfirm} onCancel={closeModal} />);
	});

	return { enableEncryption };
};
