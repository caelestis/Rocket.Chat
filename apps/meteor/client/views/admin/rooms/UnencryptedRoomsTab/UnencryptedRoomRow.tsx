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
};

const UnencryptedRoomRow = ({ room, selected, onToggleSelection, onEnableEncryption }: UnencryptedRoomRowProps) => {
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
						items={[
							{
								id: 'enable-encryption',
								icon: 'key',
								content: t('Enable_encryption'),
								textValue: t('Enable_encryption'),
								onClick: () => onEnableEncryption([_id]),
							},
						]}
					/>
				)}
			</GenericTableCell>
		</GenericTableRow>
	);
};

export default UnencryptedRoomRow;
