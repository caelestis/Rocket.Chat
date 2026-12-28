import { Box, Button, Callout, Throbber } from '@rocket.chat/fuselage';
import {
	ContextualbarClose,
	ContextualbarContent,
	ContextualbarDialog,
	ContextualbarEmptyContent,
	ContextualbarHeader,
	ContextualbarIcon,
	ContextualbarTitle,
} from '@rocket.chat/ui-client';
import { useRoomToolbox } from '@rocket.chat/ui-contexts';
import { useTranslation } from 'react-i18next';

import MessageReminderItem from './MessageReminderItem';
import { useMessageRemindersQuery } from './useMessageRemindersQuery';
import { useRoom } from '../../contexts/RoomContext';

/** The viewer's reminders still in progress for messages of this room; completed ones live on the reminders page. */
const MessageRemindersTab = () => {
	const { t } = useTranslation();
	const { closeTab } = useRoomToolbox();
	const room = useRoom();
	const { data, isPending, isError, hasNextPage, isFetchingNextPage, fetchNextPage } = useMessageRemindersQuery('active', room._id);

	return (
		<ContextualbarDialog>
			<ContextualbarHeader>
				<ContextualbarIcon name='bell' />
				<ContextualbarTitle>{t('Message_reminders')}</ContextualbarTitle>
				<ContextualbarClose onClick={closeTab} />
			</ContextualbarHeader>
			<ContextualbarContent flush>
				{isPending && <Throbber />}
				{isError && (
					<Box padding={16}>
						<Callout type='danger'>{t('Message_reminders_load_failed')}</Callout>
					</Box>
				)}
				{data?.items.length === 0 && (
					<ContextualbarEmptyContent icon='bell' title={t('Message_reminders_none')} subtitle={t('Message_reminders_none_hint')} />
				)}
				{data && data.items.length > 0 && (
					<Box is='ul' paddingInline={16} paddingBlock={12}>
						{data.items.map((record) => (
							<MessageReminderItem key={record._id} record={record} />
						))}
						{hasNextPage && (
							<Box display='flex' justifyContent='center' paddingBlock={8}>
								<Button size='small' onClick={() => void fetchNextPage()} loading={isFetchingNextPage}>
									{t('Load_more')}
								</Button>
							</Box>
						)}
					</Box>
				)}
			</ContextualbarContent>
		</ContextualbarDialog>
	);
};

export default MessageRemindersTab;
