import { CheckBox } from '@rocket.chat/fuselage';
import type { TableColumnWidth } from '@rocket.chat/fuselage';
import { GenericTableBody, GenericTableHeader, GenericTableHeaderCell, GenericTableLoadingTable } from '@rocket.chat/ui-client';
import { useTranslation } from 'react-i18next';

import UnencryptedRoomRow from './UnencryptedRoomRow';
import { canBeEncrypted } from './unencryptedRoom';
import type { UnencryptedRoom, UnencryptedRoomsSortField } from './unencryptedRoom';
import RoomsTable from '../encryption/layout/RoomsTable';

const COLUMNS: TableColumnWidth[] = ['x48', 'auto', 'x130', 'x200', 'x200', 'x140', 'x48'];

export type UnencryptedRoomsTableProps = {
	/** `undefined` while the page is loading */
	rooms: UnencryptedRoom[] | undefined;
	/** Only rooms of this page that can be encrypted */
	selectedIds: ReadonlySet<UnencryptedRoom['_id']>;
	sortBy: UnencryptedRoomsSortField;
	sortDirection: 'asc' | 'desc';
	onSort: (field: UnencryptedRoomsSortField) => void;
	onToggleRoom: (rid: UnencryptedRoom['_id']) => void;
	onToggleAllRooms: () => void;
	onEnableEncryption: (rids: UnencryptedRoom['_id'][]) => void;
	onEncryptHistory: (rids: UnencryptedRoom['_id'][]) => void;
};

const UnencryptedRoomsTable = ({
	rooms,
	selectedIds,
	sortBy,
	sortDirection,
	onSort,
	onToggleRoom,
	onToggleAllRooms,
	onEnableEncryption,
	onEncryptHistory,
}: UnencryptedRoomsTableProps) => {
	const { t } = useTranslation();

	const selectableCount = rooms?.filter(canBeEncrypted).length ?? 0;
	const allSelected = selectableCount > 0 && selectedIds.size === selectableCount;

	return (
		<RoomsTable columns={COLUMNS} aria-label={t('Rooms_without_encryption')}>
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
				<GenericTableHeaderCell
					key='usersCount'
					sort='usersCount'
					direction={sortDirection}
					active={sortBy === 'usersCount'}
					onClick={onSort}
				>
					{t('Members_with_encryption_keys')}
				</GenericTableHeaderCell>
				<GenericTableHeaderCell key='lm' sort='lm' direction={sortDirection} active={sortBy === 'lm'} onClick={onSort}>
					{t('Last_Message')}
				</GenericTableHeaderCell>
				<GenericTableHeaderCell key='disabledAt'>{t('Encryption_turned_off_at')}</GenericTableHeaderCell>
				<GenericTableHeaderCell key='disabledBy'>{t('Encryption_turned_off_by')}</GenericTableHeaderCell>
				<GenericTableHeaderCell key='actions' />
			</GenericTableHeader>
			<GenericTableBody>
				{rooms ? (
					rooms.map((room) => (
						<UnencryptedRoomRow
							key={room._id}
							room={room}
							selected={selectedIds.has(room._id)}
							onToggleSelection={onToggleRoom}
							onEnableEncryption={onEnableEncryption}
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

export default UnencryptedRoomsTable;
