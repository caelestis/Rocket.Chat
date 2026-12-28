import type { IMessageReminder, Serialized } from '@rocket.chat/core-typings';
import { Box, Button, ButtonGroup, Icon } from '@rocket.chat/fuselage';
import { useFormatDateAndTime } from '@rocket.chat/ui-client';
import { useEndpoint, useSetModal, useSetting, useToastMessageDispatch, useUserSubscription } from '@rocket.chat/ui-contexts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { messageRemindersQueryKey } from './useMessageRemindersQuery';
import { readReminderMessage } from '../../../../lib/messageReminders/readReminderMessage';
import { roomCoordinator } from '../../../../lib/rooms/roomCoordinator';
import { setMessageJumpQueryStringParameter } from '../../../../lib/utils/setMessageJumpQueryStringParameter';
import RemindMessageModal from '../../modals/RemindMessageModal';

type MessageReminderItemProps = {
	record: Serialized<IMessageReminder>;
	/** Outside the room the card names it and jumping opens it. */
	showRoom?: boolean;
};

const MessageReminderItem = ({ record, showRoom = false }: MessageReminderItemProps) => {
	const { t } = useTranslation();
	const formatDateAndTime = useFormatDateAndTime();
	const setModal = useSetModal();
	const dispatchToastMessage = useToastMessageDispatch();
	const queryClient = useQueryClient();
	const useRealName = useSetting('UI_Use_Real_Name', false);
	const subscription = useUserSubscription(record.rid);

	const update = useEndpoint('POST', '/v1/messageReminders.update');
	const cancel = useEndpoint('POST', '/v1/messageReminders.cancel');
	const complete = useEndpoint('POST', '/v1/messageReminders.complete');
	const hide = useEndpoint('POST', '/v1/messageReminders.hide');
	const reopen = useEndpoint('POST', '/v1/messageReminders.reopen');
	const completed = !!record.doneAt;

	const preview = useQuery({
		queryKey: ['message-reminder-preview', record.mid],
		queryFn: () => readReminderMessage(record.mid, useRealName),
		staleTime: 5 * 60 * 1000,
	});

	const mutation = useMutation({
		mutationFn: async (run: () => Promise<unknown>) => run(),
		onSuccess: () => {
			setModal(null);
			void queryClient.invalidateQueries({ queryKey: messageRemindersQueryKey });
		},
		onError: (error) => dispatchToastMessage({ type: 'error', message: error }),
	});

	const reschedule = () =>
		setModal(
			<RemindMessageModal
				initialValue={new Date(record.remindAt)}
				onClose={() => setModal(null)}
				onConfirm={async (when) => {
					await mutation.mutateAsync(() => update({ _id: record._id, remindAt: when.toISOString() }));
				}}
			/>,
		);

	const jump = () => {
		if (!showRoom) {
			setMessageJumpQueryStringParameter(record.mid);
			return;
		}
		if (subscription) {
			roomCoordinator.openRouteLink(subscription.t, subscription, { msg: record.mid });
		}
	};

	const stateLabel = () => {
		if (completed) {
			return t(record.doneBy === 'hide' ? 'Reminder_hidden_at' : 'Reminder_done_at', { date: formatDateAndTime(record.doneAt as string) });
		}
		if (record.status === 'failed') {
			return t('Message_reminder_failed', { reason: record.error ?? '' });
		}
		if (record.status === 'sent') {
			return t('Reminder_sent_at', { date: formatDateAndTime(record.sentAt ?? record.remindAt) });
		}
		return t('Reminder_set_for', { date: formatDateAndTime(record.remindAt) });
	};

	const stateIcon = () => {
		if (completed) {
			return 'check';
		}
		return record.status === 'failed' ? 'warning' : 'bell';
	};

	const previewText = () => {
		if (preview.isPending) {
			return '…';
		}
		if (!preview.data || preview.data.gone) {
			return t('Message_reminder_message_gone');
		}
		if (!preview.data.decrypted) {
			return t('Scheduled_message_cannot_decrypt');
		}
		return preview.data.text || t('Message_with_attachment');
	};

	return (
		<Box
			is='li'
			marginBlockEnd={12}
			paddingInline={16}
			paddingBlock={12}
			borderWidth='default'
			borderColor='extra-light'
			borderRadius='small'
		>
			{showRoom && (
				<Box fontScale='p2m' color='default' marginBlockEnd={4}>
					{subscription?.fname || subscription?.name || t('Room_not_found')}
				</Box>
			)}
			<Box
				display='flex'
				alignItems='center'
				gap={4}
				fontScale='c2'
				color={!completed && record.status === 'failed' ? 'danger' : 'hint'}
				marginBlockEnd={4}
			>
				<Icon name={stateIcon()} size='x16' />
				{stateLabel()}
			</Box>
			{preview.data && !preview.data.gone && (
				<Box fontScale='c1' color='hint' marginBlockEnd={2}>
					{preview.data.author} · {formatDateAndTime(preview.data.ts)}
				</Box>
			)}
			<Box fontScale='p2' color='default' style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
				{previewText()}
			</Box>
			<Box marginBlockStart={8}>
				<ButtonGroup>
					<Button size='small' onClick={jump} disabled={!preview.data || preview.data.gone || (showRoom && !subscription)}>
						{t('Jump_to_message')}
					</Button>
					{!completed && (
						<>
							<Button size='small' variant='warning' onClick={reschedule} disabled={mutation.isPending}>
								{t('Reschedule')}
							</Button>
							<Button
								size='small'
								variant='success'
								onClick={() => mutation.mutate(() => complete({ _id: record._id }))}
								disabled={mutation.isPending}
							>
								{t('Reminder_mark_done')}
							</Button>
						</>
					)}
					{completed && (
						<Button
							size='small'
							variant='warning'
							onClick={() => mutation.mutate(() => reopen({ _id: record._id }))}
							disabled={mutation.isPending}
						>
							{t('Reminder_reopen')}
						</Button>
					)}
					<Button size='small' onClick={() => mutation.mutate(() => hide({ _id: record._id }))} disabled={mutation.isPending}>
						{t('Hide')}
					</Button>
					{!completed && record.status === 'pending' && (
						<Button
							size='small'
							variant='danger'
							onClick={() => mutation.mutate(() => cancel({ _id: record._id }))}
							disabled={mutation.isPending}
						>
							{t('Cancel')}
						</Button>
					)}
				</ButtonGroup>
			</Box>
		</Box>
	);
};

export default MessageReminderItem;
