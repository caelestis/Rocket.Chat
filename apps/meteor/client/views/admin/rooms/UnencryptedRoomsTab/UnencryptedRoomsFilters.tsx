import { Button, ButtonGroup } from '@rocket.chat/fuselage';
import type { OptionProp } from '@rocket.chat/ui-client';
import { MultiSelectCustom } from '@rocket.chat/ui-client';
import type { ChangeEvent } from 'react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { isFilterableRoomType } from './unencryptedRoom';
import type { FilterableRoomType } from './unencryptedRoom';
import { FilterBar, FilterBarFilters, FilterBarSearch } from '../../../../components/FilterBar';

const ROOM_TYPE_OPTIONS = [
	{ id: 'd', text: 'Direct_Message' },
	{ id: 'p', text: 'Private_Channels' },
	{ id: 'c', text: 'Public_Channels' },
] as const satisfies readonly { id: FilterableRoomType; text: string }[];

export type UnencryptedRoomsFiltersProps = {
	text: string;
	onTextChange: (text: string) => void;
	types: readonly FilterableRoomType[];
	onTypesChange: (types: FilterableRoomType[]) => void;
	selectedCount: number;
	onEnableEncryption: () => void;
	onEncryptHistory: () => void;
};

const UnencryptedRoomsFilters = ({
	text,
	onTextChange,
	types,
	onTypesChange,
	selectedCount,
	onEnableEncryption,
	onEncryptHistory,
}: UnencryptedRoomsFiltersProps) => {
	const { t } = useTranslation();

	const typeOptions = useMemo<OptionProp[]>(
		() => [
			{ id: 'filter_by_room', text: 'Filter_by_room', isGroupTitle: true },
			...ROOM_TYPE_OPTIONS.map((option) => ({ ...option, checked: types.includes(option.id) })),
		],
		[types],
	);

	return (
		<FilterBar>
			<FilterBarSearch
				name='search-unencrypted-rooms'
				placeholder={t('Search_rooms')}
				value={text}
				onChange={(event: ChangeEvent<HTMLInputElement>) => onTextChange(event.currentTarget.value)}
			/>
			<FilterBarFilters>
				<MultiSelectCustom
					dropdownOptions={typeOptions}
					defaultTitle='All_rooms'
					selectedOptionsTitle='Rooms'
					selectedOptions={typeOptions.filter((option) => option.checked)}
					setSelectedOptions={(options) => onTypesChange(options.map(({ id }) => id).filter(isFilterableRoomType))}
				/>
			</FilterBarFilters>
			<ButtonGroup wrap>
				<Button variant='primary' disabled={selectedCount === 0} onClick={onEnableEncryption}>
					{t('Enable_encryption_in_selected_rooms', { selected: selectedCount })}
				</Button>
				<Button disabled={selectedCount === 0} onClick={onEncryptHistory}>
					{t('Enable_encryption_and_encrypt_history_in_selected_rooms', { selected: selectedCount })}
				</Button>
			</ButtonGroup>
		</FilterBar>
	);
};

export default UnencryptedRoomsFilters;
