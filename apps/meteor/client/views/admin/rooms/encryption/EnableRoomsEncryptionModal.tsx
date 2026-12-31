import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { GenericModal } from '@rocket.chat/ui-client';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import RichContent from '../../../../components/RichContent';

export type EnableRoomsEncryptionModalProps = {
	roomsCount: number;
	onConfirm: () => Promise<void>;
	onCancel: () => void;
};

const EnableRoomsEncryptionModal = ({ roomsCount, onConfirm, onCancel }: EnableRoomsEncryptionModalProps) => {
	const { t } = useTranslation();
	const [isEnabling, setEnabling] = useState(false);

	const handleConfirm = useStableCallback(async () => {
		setEnabling(true);
		try {
			await onConfirm();
		} finally {
			setEnabling(false);
		}
	});

	return (
		<GenericModal
			variant='warning'
			title={t('Enable_encryption_in_rooms_title', { count: roomsCount })}
			confirmText={t('Enable_encryption')}
			confirmLoading={isEnabling}
			cancelDisabled={isEnabling}
			onConfirm={handleConfirm}
			onCancel={onCancel}
		>
			<RichContent>
				<ul>
					<li>{t('Enable_encryption_warning_cannot_be_turned_off')}</li>
					<li>{t('Enable_encryption_warning_integrations')}</li>
					<li>{t('Enable_encryption_warning_existing_messages')}</li>
				</ul>
			</RichContent>
		</GenericModal>
	);
};

export default EnableRoomsEncryptionModal;
