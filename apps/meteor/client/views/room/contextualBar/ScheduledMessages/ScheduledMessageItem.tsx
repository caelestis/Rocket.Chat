import type { IScheduledMessage, Serialized } from '@rocket.chat/core-typings';
import { Box, Button, ButtonGroup, Icon, TextAreaInput } from '@rocket.chat/fuselage';
import { GenericModal, useFormatDateAndTime } from '@rocket.chat/ui-client';
import { useEndpoint, useSetModal, useToastMessageDispatch } from '@rocket.chat/ui-contexts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { scheduledMessagesQueryKey } from './useScheduledMessagesQuery';
import { decryptScheduledMessage, reencryptScheduledText } from '../../../../lib/scheduledMessages/decryptScheduledMessage';
import ScheduleMessageModal from '../../modals/ScheduleMessageModal';

type ScheduledMessageItemProps = {
	record: Serialized<IScheduledMessage>;
};

const ScheduledMessageItem = ({ record }: ScheduledMessageItemProps) => {
	const { t } = useTranslation();
	const formatDateAndTime = useFormatDateAndTime();
	const setModal = useSetModal();
	const dispatchToastMessage = useToastMessageDispatch();
	const queryClient = useQueryClient();
	const [editing, setEditing] = useState<string | null>(null);

	const update = useEndpoint('POST', '/v1/scheduledMessages.update');
	const cancel = useEndpoint('POST', '/v1/scheduledMessages.cancel');
	const sendNow = useEndpoint('POST', '/v1/scheduledMessages.sendNow');

	const readable = useQuery({
		queryKey: [...scheduledMessagesQueryKey(record.rid), record._id, record._updatedAt],
		queryFn: () => decryptScheduledMessage(record),
	});

	const refresh = () => queryClient.invalidateQueries({ queryKey: scheduledMessagesQueryKey(record.rid) });

	const mutation = useMutation({
		mutationFn: async (run: () => Promise<unknown>) => run(),
		onSuccess: () => {
			setEditing(null);
			setModal(null);
			void refresh();
		},
		onError: (error) => dispatchToastMessage({ type: 'error', message: error }),
	});

	const reschedule = () =>
		setModal(
			<ScheduleMessageModal
				initialValue={new Date(record.scheduledAt)}
				title={t('Reschedule')}
				confirmLabel={t('Reschedule')}
				onClose={() => setModal(null)}
				onConfirm={async (when) => {
					await mutation.mutateAsync(() => update({ _id: record._id, scheduledAt: when.toISOString() }));
				}}
			/>,
		);

	const confirmCancel = () =>
		setModal(
			<GenericModal
				variant='danger'
				title={t('Cancel_scheduled_message')}
				confirmText={t('Cancel_scheduled_message')}
				onConfirm={() => mutation.mutate(() => cancel({ _id: record._id }))}
				onCancel={() => setModal(null)}
				onClose={() => setModal(null)}
			>
				{t('Cancel_scheduled_message_confirmation')}
			</GenericModal>,
		);

	const saveText = () => {
		if (editing === null || !readable.data) {
			return;
		}
		const text = editing.trim();
		if (!text && readable.data.fileNames.length === 0) {
			dispatchToastMessage({ type: 'warning', message: t('Scheduled_message_empty') });
			return;
		}
		mutation.mutate(async () => update({ _id: record._id, message: await reencryptScheduledText(record, readable.data, text) }));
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
			<Box
				display='flex'
				alignItems='center'
				gap={4}
				fontScale='c2'
				color={record.status === 'failed' ? 'danger' : 'hint'}
				marginBlockEnd={4}
			>
				<Icon name={record.status === 'failed' ? 'warning' : 'clock'} size='x16' />
				{record.status === 'failed'
					? t('Scheduled_message_failed', { reason: record.error ?? '' })
					: t('Scheduled_for', { date: formatDateAndTime(record.scheduledAt) })}
			</Box>
			{editing === null ? (
				<Box fontScale='p2' color='default' style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
					{readable.isPending && '…'}
					{readable.data && (readable.data.decrypted ? readable.data.text : t('Scheduled_message_cannot_decrypt'))}
				</Box>
			) : (
				<TextAreaInput
					rows={3}
					value={editing}
					onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setEditing(event.currentTarget.value)}
				/>
			)}
			{readable.data && readable.data.fileNames.length > 0 && (
				<Box display='flex' alignItems='center' gap={4} fontScale='c1' color='hint' marginBlockStart={4}>
					<Icon name='clip' size='x16' />
					{readable.data.fileNames.join(', ')}
				</Box>
			)}
			{record.message.t === 'e2e' && (
				<Box fontScale='c1' color='hint' marginBlockStart={4}>
					{t('Scheduled_message_key_note')}
				</Box>
			)}
			<Box marginBlockStart={8}>
				<ButtonGroup>
					{editing === null ? (
						<>
							<Button
								size='small'
								variant='primary'
								onClick={() => mutation.mutate(() => sendNow({ _id: record._id }))}
								disabled={mutation.isPending}
							>
								{t('Send_now')}
							</Button>
							<Button size='small' onClick={reschedule} disabled={mutation.isPending}>
								{t('Reschedule')}
							</Button>
							<Button
								size='small'
								onClick={() => setEditing(readable.data?.text ?? '')}
								disabled={mutation.isPending || !readable.data?.decrypted}
							>
								{t('Edit')}
							</Button>
							<Button size='small' variant='danger' onClick={confirmCancel} disabled={mutation.isPending}>
								{t('Cancel')}
							</Button>
						</>
					) : (
						<>
							<Button size='small' variant='primary' onClick={saveText} loading={mutation.isPending}>
								{t('Save')}
							</Button>
							<Button size='small' onClick={() => setEditing(null)}>
								{t('Cancel')}
							</Button>
						</>
					)}
				</ButtonGroup>
			</Box>
		</Box>
	);
};

export default ScheduledMessageItem;
