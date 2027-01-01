import { Text } from '@rocket.chat/fuselage';
import { GenericMenu, GenericTableCell, GenericTableRow } from '@rocket.chat/ui-client';
import { useTranslation } from 'react-i18next';

import HistoryEncryptionState from './HistoryEncryptionState';
import { canEncryptHistory } from './encryptedRoom';
import type { EncryptedRoom } from './encryptedRoom';
import ListedRoomCells from '../encryption/ListedRoomCells';

export type EncryptedRoomRowProps = {
	room: EncryptedRoom;
	selected: boolean;
	onToggleSelection: (rid: EncryptedRoom['_id']) => void;
	onEncryptHistory: (rids: EncryptedRoom['_id'][]) => void;
};

const EncryptedRoomRow = ({ room, selected, onToggleSelection, onEncryptHistory }: EncryptedRoomRowProps) => {
	const { t } = useTranslation();

	const { _id, hasPlaintextHistory, history } = room;
	const actionable = canEncryptHistory(room);

	return (
		<GenericTableRow selected={selected}>
			<ListedRoomCells room={room} selected={selected} selectable={actionable} onToggleSelection={onToggleSelection} />
			<GenericTableCell truncate>
				{hasPlaintextHistory ? (
					<Text color='status-font-on-warning'>{t('Unencrypted_history_present')}</Text>
				) : (
					<Text color='hint'>{t('Unencrypted_history_absent')}</Text>
				)}
			</GenericTableCell>
			<GenericTableCell>
				<HistoryEncryptionState run={history} needsPreviewRefresh={room.needsPreviewRefresh} />
			</GenericTableCell>
			<GenericTableCell align='end'>
				{actionable && (
					<GenericMenu
						detached
						title={t('More_actions')}
						placement='bottom-end'
						maxWidth='x320'
						items={[
							{
								id: 'encrypt-history',
								icon: 'history',
								content: t('Encrypt_history'),
								textValue: t('Encrypt_history'),
								onClick: () => onEncryptHistory([_id]),
							},
						]}
					/>
				)}
			</GenericTableCell>
		</GenericTableRow>
	);
};

export default EncryptedRoomRow;
