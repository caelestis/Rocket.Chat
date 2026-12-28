import type { IMessageReminder, Serialized } from '@rocket.chat/core-typings';
import { Box, Button, Callout, Throbber } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import { useLoadMoreOnScroll } from './useLoadMoreOnScroll';
import MessageReminderItem from '../room/contextualBar/MessageReminders/MessageReminderItem';

type ReminderColumnProps = {
	title: string;
	emptyText: string;
	items: Serialized<IMessageReminder>[] | undefined;
	total: number;
	isPending: boolean;
	isError: boolean;
	hasNextPage: boolean;
	isFetchingNextPage: boolean;
	onLoadMore: () => void;
};

/** One scrollable group; the next page loads as the user nears the bottom. */
const ReminderColumn = ({
	title,
	emptyText,
	items,
	total,
	isPending,
	isError,
	hasNextPage,
	isFetchingNextPage,
	onLoadMore,
}: ReminderColumnProps) => {
	const { t } = useTranslation();
	const scrollRef = useLoadMoreOnScroll(onLoadMore, hasNextPage && !isFetchingNextPage);

	return (
		<Box is='section' display='flex' flexDirection='column' flexGrow={1} flexBasis={0} minWidth={0} minHeight={0}>
			<Box is='h2' fontScale='h4' marginBlockEnd={12} flexShrink={0}>
				{title} ({total})
			</Box>
			<Box ref={scrollRef} flexGrow={1} minHeight={0} overflow='hidden auto' paddingInlineEnd={4}>
				{isPending && <Throbber />}
				{isError && <Callout type='danger'>{t('Message_reminders_load_failed')}</Callout>}
				{items && items.length === 0 && (
					<Box fontScale='p2' color='hint'>
						{emptyText}
					</Box>
				)}
				{items && items.length > 0 && (
					<Box is='ul'>
						{items.map((record) => (
							<MessageReminderItem key={record._id} record={record} showRoom />
						))}
					</Box>
				)}
				{hasNextPage && (
					<Box display='flex' justifyContent='center' paddingBlock={8}>
						<Button size='small' onClick={onLoadMore} loading={isFetchingNextPage}>
							{t('Load_more')}
						</Button>
					</Box>
				)}
			</Box>
		</Box>
	);
};

export default ReminderColumn;
