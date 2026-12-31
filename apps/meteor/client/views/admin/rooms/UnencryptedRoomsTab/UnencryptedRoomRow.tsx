import { GenericMenu, GenericTableCell, GenericTableRow, useFormatDateAndTime } from '@rocket.chat/ui-client';
import { useTranslation } from 'react-i18next';

import { canBeEncrypted } from './unencryptedRoom';
import type { UnencryptedRoom } from './unencryptedRoom';
import ListedRoomCells from '../encryption/ListedRoomCells';

export type UnencryptedRoomRowProps = {
	room: UnencryptedRoom;
	selected: boolean;
	onToggleSelection: (rid: UnencryptedRoom['_id']) => void;
	onEnableEncryption: (rids: UnencryptedRoom['_id'][]) => void;
	onEncryptHistory: (rids: UnencryptedRoom['_id'][]) => void;
};

const UnencryptedRoomRow = ({ room, selected, onToggleSelection, onEnableEncryption, onEncryptHistory }: UnencryptedRoomRowProps) => {
	const { t } = useTranslation();
	const formatDateAndTime = useFormatDateAndTime();

	const { _id, disabled } = room;
	const encryptable = canBeEncrypted(room);

	return (
		<GenericTableRow selected={selected}>
			<ListedRoomCells room={room} selected={selected} selectable={encryptable} onToggleSelection={onToggleSelection} />
			<GenericTableCell truncate>{disabled ? formatDateAndTime(disabled.at) : undefined}</GenericTableCell>
			<GenericTableCell truncate>{disabled?.by.username}</GenericTableCell>
			<GenericTableCell align='end'>
				{encryptable && (
					<GenericMenu
						detached
						title={t('More_actions')}
						placement='bottom-end'
						maxWidth='x320'
						items={[
							{
								id: 'enable-encryption',
								icon: 'key',
								content: t('Enable_encryption'),
								textValue: t('Enable_encryption'),
								onClick: () => onEnableEncryption([_id]),
							},
							{
								id: 'enable-encryption-and-encrypt-history',
								icon: 'history',
								content: t('Enable_encryption_and_encrypt_history'),
								textValue: t('Enable_encryption_and_encrypt_history'),
								onClick: () => onEncryptHistory([_id]),
							},
						]}
					/>
				)}
			</GenericTableCell>
		</GenericTableRow>
	);
};

export default UnencryptedRoomRow;
