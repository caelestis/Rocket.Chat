import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { GenericModal } from '@rocket.chat/ui-client';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import RichContent from '../../../../components/RichContent';

export type EncryptRoomsHistoryModalProps = {
	roomsCount: number;
	/** `true` when the rooms are not encrypted yet, so confirming also turns encryption on in them */
	enablesEncryption: boolean;
	onConfirm: () => Promise<void>;
	onCancel: () => void;
};

/**
 * Asks an administrator to confirm that the server encrypts what the rooms store in the clear, after telling what cannot be taken back.
 */
const EncryptRoomsHistoryModal = ({ roomsCount, enablesEncryption, onConfirm, onCancel }: EncryptRoomsHistoryModalProps) => {
	const { t } = useTranslation();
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
					? t('Enable_encryption_and_encrypt_history_in_rooms_title', { count: roomsCount })
					: t('Encrypt_history_in_rooms_title', { count: roomsCount })
			}
			confirmText={enablesEncryption ? t('Enable_encryption_and_encrypt_history') : t('Encrypt_history')}
			confirmLoading={isStarting}
			cancelDisabled={isStarting}
			onConfirm={handleConfirm}
			onCancel={onCancel}
		>
			<RichContent>
				<ul>
					<li>{t('Encrypt_history_warning_cannot_be_undone')}</li>
					<li>{t('Encrypt_history_warning_backup_first')}</li>
					<li>{t('Encrypt_history_warning_separate_key')}</li>
					<li>{t('Encrypt_history_warning_search_and_previews')}</li>
					<li>{t('Encrypt_history_warning_reload_for_files')}</li>
					{enablesEncryption && <li>{t('Enable_encryption_warning_cannot_be_turned_off')}</li>}
					{enablesEncryption && <li>{t('Enable_encryption_warning_integrations')}</li>}
				</ul>
			</RichContent>
		</GenericModal>
	);
};

export default EncryptRoomsHistoryModal;
