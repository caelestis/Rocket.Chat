import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { GenericModal } from '@rocket.chat/ui-client';
import { useEndpoint, useSetting } from '@rocket.chat/ui-contexts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import RichContent from '../../../../components/RichContent';
import { roomsQueryKeys } from '../../../../lib/queryKeys';

export type EncryptRoomsHistoryModalProps = {
	rids: string[];
	roomNames: string[];
	/** `true` when the rooms are not encrypted yet, so confirming also turns encryption on in them */
	enablesEncryption: boolean;
	onConfirm: () => Promise<void>;
	onCancel: () => void;
};

/**
 * Asks an administrator to confirm that the server encrypts what the rooms store in the clear, after telling what cannot be taken back.
 */
const EncryptRoomsHistoryModal = ({ rids, roomNames, enablesEncryption, onConfirm, onCancel }: EncryptRoomsHistoryModalProps) => {
	const { t } = useTranslation();
	const encryptFiles = useSetting<boolean>('E2E_Enable_Encrypt_Files', true);
	const countHistoryFiles = useEndpoint('POST', '/v1/e2e.countHistoryFiles');
	const { data, isLoading } = useQuery({
		queryKey: [...roomsQueryKeys.all, 'count-history-files', rids],
		queryFn: () => countHistoryFiles({ rids }),
		enabled: !encryptFiles,
		gcTime: 0,
		retry: false,
	});
	const [isStarting, setStarting] = useState(false);

	const handleConfirm = useStableCallback(async () => {
		setStarting(true);
		try {
			await onConfirm();
		} finally {
			setStarting(false);
		}
	});

	return (
		<GenericModal
			variant='danger'
			title={
				enablesEncryption
					? t('Enable_encryption_and_encrypt_history_in_rooms_title', { count: roomNames.length })
					: t('Encrypt_history_in_rooms_title', { count: roomNames.length })
			}
			confirmText={enablesEncryption ? t('Enable_encryption_and_encrypt_history') : t('Encrypt_history')}
			confirmLoading={isStarting || isLoading}
			cancelDisabled={isStarting}
			onConfirm={handleConfirm}
			onCancel={onCancel}
		>
			<RichContent>
				<p>
					<strong>{roomNames.join(', ')}</strong>
				</p>
				<ul>
					<li>{encryptFiles ? t('Encrypt_history_warning_cannot_be_undone') : t('Encrypt_history_warning_files_disabled')}</li>
					{!encryptFiles && data && <li>{t('Encrypt_history_warning_files_pending', { files: data.files })}</li>}
					<li>{t('Encrypt_history_warning_backup_first')}</li>
					<li>{t('Encrypt_history_warning_separate_key')}</li>
					<li>{t('Encrypt_history_warning_search_and_previews')}</li>
					{encryptFiles && <li>{t('Encrypt_history_warning_reload_for_files')}</li>}
					{enablesEncryption && <li>{t('Enable_encryption_warning_cannot_be_turned_off')}</li>}
					{enablesEncryption && <li>{t('Enable_encryption_warning_integrations')}</li>}
				</ul>
			</RichContent>
		</GenericModal>
	);
};

export default EncryptRoomsHistoryModal;
