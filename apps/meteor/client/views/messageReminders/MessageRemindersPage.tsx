import { Box } from '@rocket.chat/fuselage';
import { Page, PageHeader, PageContent } from '@rocket.chat/ui-client';
import { useLayout } from '@rocket.chat/ui-contexts';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import ReminderColumn from './ReminderColumn';
import { useMessageRemindersQuery } from '../room/contextualBar/MessageReminders/useMessageRemindersQuery';

/** Every reminder of the viewer across rooms, newest first: still in progress beside the ones they ticked or hid. */
const MessageRemindersPage = () => {
	const { t } = useTranslation();
	const { isMobile } = useLayout();
	const active = useMessageRemindersQuery('active');
	const completed = useMessageRemindersQuery('completed');
	const { fetchNextPage: fetchMoreActive } = active;
	const { fetchNextPage: fetchMoreCompleted } = completed;
	const loadMoreActive = useCallback(() => void fetchMoreActive(), [fetchMoreActive]);
	const loadMoreCompleted = useCallback(() => void fetchMoreCompleted(), [fetchMoreCompleted]);

	return (
		<Page background='room'>
			<PageHeader title={t('Message_reminders')} />
			<PageContent display='flex' flexDirection='column' overflow='hidden'>
				{/* No wrapping: a wrapped flex line grows to its content and the columns could no longer scroll on their own. */}
				<Box display='flex' flexDirection={isMobile ? 'column' : 'row'} flexGrow={1} minHeight={0} paddingBlock={16} style={{ gap: 24 }}>
					<ReminderColumn
						title={t('Reminders_in_progress')}
						emptyText={t('Message_reminders_none_anywhere')}
						items={active.data?.items}
						total={active.data?.total ?? 0}
						isPending={active.isPending}
						isError={active.isError}
						hasNextPage={active.hasNextPage}
						isFetchingNextPage={active.isFetchingNextPage}
						onLoadMore={loadMoreActive}
					/>
					<ReminderColumn
						title={t('Reminders_completed')}
						emptyText={t('Reminders_none_completed')}
						items={completed.data?.items}
						total={completed.data?.total ?? 0}
						isPending={completed.isPending}
						isError={completed.isError}
						hasNextPage={completed.hasNextPage}
						isFetchingNextPage={completed.isFetchingNextPage}
						onLoadMore={loadMoreCompleted}
					/>
				</Box>
			</PageContent>
		</Page>
	);
};

export default MessageRemindersPage;
