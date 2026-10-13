import { Box, Callout, Throbber } from '@rocket.chat/fuselage';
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

import ScheduledMessageItem from './ScheduledMessageItem';
import { useScheduledMessagesQuery } from './useScheduledMessagesQuery';
import { useRoom } from '../../contexts/RoomContext';

/** The viewer's own scheduled messages for this room; nobody else can list them. */
const ScheduledMessagesTab = () => {
	const { t } = useTranslation();
	const { closeTab } = useRoomToolbox();
	const room = useRoom();
	const { data, isPending, isError } = useScheduledMessagesQuery(room._id);

	return (
		<ContextualbarDialog>
			<ContextualbarHeader>
				<ContextualbarIcon name='clock' />
				<ContextualbarTitle>{t('Scheduled_messages')}</ContextualbarTitle>
				<ContextualbarClose onClick={closeTab} />
			</ContextualbarHeader>
			<ContextualbarContent paddingInline={0}>
				{isPending && <Throbber />}
				{isError && (
					<Callout type='danger' margin={16}>
						{t('Scheduled_messages_load_failed')}
					</Callout>
				)}
				{data && data.length === 0 && (
					<ContextualbarEmptyContent icon='clock' title={t('Scheduled_messages_none')} subtitle={t('Scheduled_messages_none_hint')} />
				)}
				{data && data.length > 0 && (
					<Box is='ul' paddingInline={16} paddingBlock={12}>
						{data.map((record) => (
							<ScheduledMessageItem key={record._id} record={record} />
						))}
					</Box>
				)}
			</ContextualbarContent>
		</ContextualbarDialog>
	);
};

export default ScheduledMessagesTab;
