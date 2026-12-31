import { CheckBox, Icon } from '@rocket.chat/fuselage';
import { RoomAvatar } from '@rocket.chat/ui-avatar';
import { GenericTableCell, useFormatDateAndTime } from '@rocket.chat/ui-client';
import { useTranslation } from 'react-i18next';

import RoomIdentity from './layout/RoomIdentity';
import { ENCRYPTION_BLOCKER_LABELS, getRoomDisplayName, getRoomIconName, getRoomTypeLabel } from './listedRoom';
import type { ListedRoom } from './listedRoom';

export type ListedRoomCellsProps = {
	room: ListedRoom;
	selected: boolean;
	/** `false` when no action can reach the room now, so ticking it would do nothing */
	selectable: boolean;
	onToggleSelection: (rid: ListedRoom['_id']) => void;
};

/**
 * The cells every list of the room encryption administration starts a row with: the tick that
 * selects the room, who the room is and what keeps it from being encrypted, how many members
 * hold keys, and its last message.
 */
const ListedRoomCells = ({ room, selected, selectable, onToggleSelection }: ListedRoomCellsProps) => {
	const { t } = useTranslation();
	const formatDateAndTime = useFormatDateAndTime();

	const { _id, usersCount, membersWithKeys, lm, blocker } = room;
	const name = getRoomDisplayName(room);
	const avatarRoom = { ...room, name };

	return (
		<>
			<GenericTableCell>
				<CheckBox
					checked={selected}
					disabled={!selectable}
					aria-label={t('Select_room_name', { roomName: name })}
					onChange={() => onToggleSelection(_id)}
				/>
			</GenericTableCell>
			<GenericTableCell>
				<RoomIdentity
					avatar={<RoomAvatar size='x28' room={avatarRoom} />}
					icon={<Icon name={getRoomIconName(room)} size='x20' />}
					note={t(blocker ? ENCRYPTION_BLOCKER_LABELS[blocker] : getRoomTypeLabel(room))}
				>
					{name}
				</RoomIdentity>
			</GenericTableCell>
			<GenericTableCell truncate>{t('Members_with_keys_of_total', { withKeys: membersWithKeys, total: usersCount })}</GenericTableCell>
			<GenericTableCell truncate>{lm ? formatDateAndTime(lm) : undefined}</GenericTableCell>
		</>
	);
};

export default ListedRoomCells;
