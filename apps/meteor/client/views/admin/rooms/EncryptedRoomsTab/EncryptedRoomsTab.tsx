import { Button, Pagination, States, StatesAction, StatesActions, StatesIcon, StatesTitle } from '@rocket.chat/fuselage';
import { useDebouncedValue, useStableCallback } from '@rocket.chat/fuselage-hooks';
import { GenericNoResults, usePaginatedQuery, usePagination, useSort } from '@rocket.chat/ui-client';
import { useEndpoint } from '@rocket.chat/ui-contexts';
import type { ChangeEvent } from 'react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import EncryptedRoomsTable from './EncryptedRoomsTable';
import { canEncryptHistory, isHistoryBeingEncrypted } from './encryptedRoom';
import type { EncryptedRoomsPage, EncryptedRoomsSortField } from './encryptedRoom';
import FilterByText from '../../../../components/FilterByText';
import { roomsQueryKeys } from '../../../../lib/queryKeys';
import { usePageSelection } from '../encryption/usePageSelection';
import { useRoomsEncryptionActions } from '../encryption/useRoomsEncryptionActions';

/** How often the list is read again while the server is encrypting the history of a room on the page. */
const PROGRESS_REFRESH_MS = 3000;

/**
 * The encrypted rooms and what is left of their history in the clear, with the means to have the server encrypt it in one or several of them.
 */
const EncryptedRoomsTab = () => {
	const { t } = useTranslation();

	const [text, setText] = useState('');
	const { sortBy, sortDirection, setSort } = useSort<EncryptedRoomsSortField>('lm', 'desc');

	const filter = useDebouncedValue(text, 500);

	const query = useMemo(() => ({ ...(filter && { filter }), sortBy, sortDirection }), [filter, sortBy, sortDirection]);

	const queryKey = roomsQueryKeys.adminEncryptedList(query);
	const { current, itemsPerPage, setItemsPerPage, setCurrent, ...paginationProps } = usePagination({ resetKey: queryKey });

	const getEncryptedRooms = useEndpoint('GET', '/v1/e2e.encryptedRooms');

	const { data, refetch, isSuccess, isLoading, isError } = usePaginatedQuery<EncryptedRoomsPage, 'rooms'>({
		query: {
			queryKey,
			queryFn: (page) => getEncryptedRooms({ ...query, ...page }),
			refetchInterval: ({ state }) => (state.data?.rooms.some(isHistoryBeingEncrypted) ? PROGRESS_REFRESH_MS : false),
		},
		itemsKey: 'rooms',
		offset: current,
		count: itemsPerPage,
	});

	const selection = usePageSelection({ queryKey, current, itemsPerPage, setCurrent, total: isSuccess ? data.total : undefined });
	const { encryptHistory } = useRoomsEncryptionActions({ rooms: data?.rooms, onSettled: selection.clear });

	const selectableIds = useMemo(() => data?.rooms.filter(canEncryptHistory).map(({ _id }) => _id) ?? [], [data]);
	const selectedIds = useMemo(
		() => new Set(selectableIds.filter((rid) => selection.selectedIds.has(rid))),
		[selectableIds, selection.selectedIds],
	);

	const handleToggleAllRooms = useStableCallback(() => selection.replace(selectedIds.size === selectableIds.length ? [] : selectableIds));

	const handleEncryptHistoryOfSelected = useStableCallback(() => encryptHistory([...selectedIds]));

	return (
		<>
			<FilterByText
				name='search-encrypted-rooms'
				placeholder={t('Search_rooms')}
				value={text}
				onChange={(event: ChangeEvent<HTMLInputElement>) => setText(event.currentTarget.value)}
			>
				<Button variant='primary' disabled={selectedIds.size === 0} onClick={handleEncryptHistoryOfSelected}>
					{t('Encrypt_history_in_selected_rooms', { selected: selectedIds.size })}
				</Button>
			</FilterByText>
			{isSuccess && data.rooms.length === 0 && <GenericNoResults />}
			{(isLoading || (isSuccess && data.rooms.length > 0)) && (
				<EncryptedRoomsTable
					rooms={isLoading ? undefined : data?.rooms}
					selectedIds={selectedIds}
					sortBy={sortBy}
					sortDirection={sortDirection}
					onSort={setSort}
					onToggleRoom={selection.toggle}
					onToggleAllRooms={handleToggleAllRooms}
					onEncryptHistory={encryptHistory}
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

export default EncryptedRoomsTab;
