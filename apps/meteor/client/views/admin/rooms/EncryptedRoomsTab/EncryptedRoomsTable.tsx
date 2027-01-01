import { CheckBox } from '@rocket.chat/fuselage';
import type { TableColumnWidth } from '@rocket.chat/fuselage';
import { GenericTableBody, GenericTableHeader, GenericTableHeaderCell, GenericTableLoadingTable } from '@rocket.chat/ui-client';
import { useTranslation } from 'react-i18next';

import EncryptedRoomRow from './EncryptedRoomRow';
import { canEncryptHistory } from './encryptedRoom';
import type { EncryptedRoom, EncryptedRoomsSortField } from './encryptedRoom';
import RoomsTable from '../encryption/layout/RoomsTable';

const COLUMNS: TableColumnWidth[] = ['x48', 'auto', 'x130', 'x200', 'x110', 'x260', 'x48'];

export type EncryptedRoomsTableProps = {
	/** `undefined` while the page is loading */
	rooms: EncryptedRoom[] | undefined;
	/** Only rooms of this page whose history is worth encrypting now */
	selectedIds: ReadonlySet<EncryptedRoom['_id']>;
	sortBy: EncryptedRoomsSortField;
	sortDirection: 'asc' | 'desc';
	onSort: (field: EncryptedRoomsSortField) => void;
	onToggleRoom: (rid: EncryptedRoom['_id']) => void;
	onToggleAllRooms: () => void;
	onEncryptHistory: (rids: EncryptedRoom['_id'][]) => void;
};

const EncryptedRoomsTable = ({
	rooms,
	selectedIds,
	sortBy,
	sortDirection,
	onSort,
	onToggleRoom,
	onToggleAllRooms,
	onEncryptHistory,
}: EncryptedRoomsTableProps) => {
	const { t } = useTranslation();

	const selectableCount = rooms?.filter(canEncryptHistory).length ?? 0;
	const allSelected = selectableCount > 0 && selectedIds.size === selectableCount;

	return (
		<RoomsTable columns={COLUMNS} aria-label={t('Rooms_history_encryption')}>
			<GenericTableHeader>
				<GenericTableHeaderCell key='selection'>
					<CheckBox
						checked={allSelected}
						indeterminate={selectedIds.size > 0 && !allSelected}
						disabled={selectableCount === 0}
						aria-label={t('Select_all_rooms_on_page')}
						onChange={onToggleAllRooms}
					/>
				</GenericTableHeaderCell>
				<GenericTableHeaderCell key='name' sort='name' direction={sortDirection} active={sortBy === 'name'} onClick={onSort}>
					{t('Room')}
				</GenericTableHeaderCell>
				<GenericTableHeaderCell key='membersWithKeys'>{t('Members_with_encryption_keys')}</GenericTableHeaderCell>
				<GenericTableHeaderCell key='lm' sort='lm' direction={sortDirection} active={sortBy === 'lm'} onClick={onSort}>
					{t('Last_Message')}
				</GenericTableHeaderCell>
				<GenericTableHeaderCell key='plaintextHistory'>{t('Unencrypted_history')}</GenericTableHeaderCell>
				<GenericTableHeaderCell key='state'>{t('History_encryption_state')}</GenericTableHeaderCell>
				<GenericTableHeaderCell key='actions' />
			</GenericTableHeader>
			<GenericTableBody>
				{rooms ? (
					rooms.map((room) => (
						<EncryptedRoomRow
							key={room._id}
							room={room}
							selected={selectedIds.has(room._id)}
							onToggleSelection={onToggleRoom}
							onEncryptHistory={onEncryptHistory}
						/>
					))
				) : (
					<GenericTableLoadingTable headerCells={COLUMNS.length} />
				)}
			</GenericTableBody>
		</RoomsTable>
	);
};

export default EncryptedRoomsTable;
