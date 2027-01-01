import { Pagination, States, StatesAction, StatesActions, StatesIcon, StatesTitle } from '@rocket.chat/fuselage';
import { useDebouncedValue, useStableCallback } from '@rocket.chat/fuselage-hooks';
import { GenericNoResults, usePaginatedQuery, usePagination, useSort } from '@rocket.chat/ui-client';
import { useEndpoint } from '@rocket.chat/ui-contexts';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import UnencryptedRoomsFilters from './UnencryptedRoomsFilters';
import UnencryptedRoomsTable from './UnencryptedRoomsTable';
import { canBeEncrypted } from './unencryptedRoom';
import type { FilterableRoomType, UnencryptedRoomsSortField } from './unencryptedRoom';
import { roomsQueryKeys } from '../../../../lib/queryKeys';
import { usePageSelection } from '../encryption/usePageSelection';
import { useRoomsEncryptionActions } from '../encryption/useRoomsEncryptionActions';

/**
 * The rooms whose messages are not end-to-end encrypted, with the means to encrypt one or several of them.
 */
const UnencryptedRoomsTab = () => {
	const { t } = useTranslation();

	const [text, setText] = useState('');
	const [types, setTypes] = useState<FilterableRoomType[]>([]);
	const { sortBy, sortDirection, setSort } = useSort<UnencryptedRoomsSortField>('lm', 'desc');

	const filter = useDebouncedValue(text, 500);

	const query = useMemo(
		() => ({
			...(filter && { filter }),
			...(types.length > 0 && { types }),
			sortBy,
			sortDirection,
		}),
		[filter, types, sortBy, sortDirection],
	);

	const queryKey = roomsQueryKeys.adminUnencryptedList(query);
	const { current, itemsPerPage, setItemsPerPage, setCurrent, ...paginationProps } = usePagination({ resetKey: queryKey });

	const getUnencryptedRooms = useEndpoint('GET', '/v1/e2e.unencryptedRooms');

	const { data, refetch, isSuccess, isLoading, isError } = usePaginatedQuery({
		query: {
			queryKey,
			queryFn: (page) => getUnencryptedRooms({ ...query, ...page }),
		},
		itemsKey: 'rooms',
		offset: current,
		count: itemsPerPage,
	});

	const selection = usePageSelection({ queryKey, current, itemsPerPage, setCurrent, total: isSuccess ? data.total : undefined });
	const { enableEncryption, encryptHistory } = useRoomsEncryptionActions({ rooms: data?.rooms, onSettled: selection.clear });

	const selectableIds = useMemo(() => data?.rooms.filter(canBeEncrypted).map(({ _id }) => _id) ?? [], [data]);
	const selectedIds = useMemo(
		() => new Set(selectableIds.filter((rid) => selection.selectedIds.has(rid))),
		[selectableIds, selection.selectedIds],
	);

	const handleToggleAllRooms = useStableCallback(() => selection.replace(selectedIds.size === selectableIds.length ? [] : selectableIds));

	const handleEnableSelected = useStableCallback(() => enableEncryption([...selectedIds]));

	const handleEncryptHistory = useStableCallback((rids: string[]) => encryptHistory(rids, { enablesEncryption: true }));

	const handleEncryptHistoryOfSelected = useStableCallback(() => handleEncryptHistory([...selectedIds]));

	return (
		<>
			<UnencryptedRoomsFilters
				text={text}
				onTextChange={setText}
				types={types}
				onTypesChange={setTypes}
				selectedCount={selectedIds.size}
				onEnableEncryption={handleEnableSelected}
				onEncryptHistory={handleEncryptHistoryOfSelected}
			/>
			{isSuccess && data.rooms.length === 0 && <GenericNoResults />}
			{(isLoading || (isSuccess && data.rooms.length > 0)) && (
				<UnencryptedRoomsTable
					rooms={isLoading ? undefined : data?.rooms}
					selectedIds={selectedIds}
					sortBy={sortBy}
					sortDirection={sortDirection}
					onSort={setSort}
					onToggleRoom={selection.toggle}
					onToggleAllRooms={handleToggleAllRooms}
					onEnableEncryption={enableEncryption}
					onEncryptHistory={handleEncryptHistory}
				/>
			)}
			{isSuccess && data.rooms.length > 0 && (
				<Pagination
					divider
					current={current}
					itemsPerPage={itemsPerPage}
					count={data.total}
					onSetItemsPerPage={setItemsPerPage}
					onSetCurrent={setCurrent}
					{...paginationProps}
				/>
			)}
			{isError && (
				<States>
					<StatesIcon name='warning' variation='danger' />
					<StatesTitle>{t('Something_went_wrong')}</StatesTitle>
					<StatesActions>
						<StatesAction onClick={() => refetch()}>{t('Reload_page')}</StatesAction>
					</StatesActions>
				</States>
			)}
		</>
	);
};

export default UnencryptedRoomsTab;
