import type { IMessage } from '@rocket.chat/core-typings';
import { useEndpoint, useSetModal, useToastMessageDispatch } from '@rocket.chat/ui-contexts';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { useFormatDateAndTime } from '../../../../hooks/useFormatDateAndTime';
import { getPermaLink } from '../../../../lib/getPermaLink';
import { prepareReminderDelivery } from '../../../../lib/messageReminders/prepareReminderDelivery';
import { messageRemindersQueryKey } from '../../../../views/room/contextualBar/MessageReminders/useMessageRemindersQuery';
import RemindMessageModal from '../../../../views/room/modals/RemindMessageModal';

/** Opens the "remind me" dialog for a message and saves the choice, encrypting the note for the bot DM first. */
export const useOpenRemindMessageModal = (message: IMessage) => {
	const { t } = useTranslation();
	const setModal = useSetModal();
	const dispatchToastMessage = useToastMessageDispatch();
	const formatDateAndTime = useFormatDateAndTime();
	const queryClient = useQueryClient();
	const create = useEndpoint('POST', '/v1/messageReminders.create');

	return () =>
		setModal(
			<RemindMessageModal
				onClose={() => setModal(null)}
				onConfirm={async (when) => {
					try {
						const delivery = await prepareReminderDelivery(`${t('Message_reminder_due')}\n${await getPermaLink(message._id)}`);
						await create({ mid: message._id, remindAt: when.toISOString(), delivery });
						dispatchToastMessage({ type: 'success', message: t('Reminder_set_for', { date: formatDateAndTime(when) }) });
						void queryClient.invalidateQueries({ queryKey: messageRemindersQueryKey });
						setModal(null);
					} catch (error) {
						dispatchToastMessage({ type: 'error', message: error });
					}
				}}
			/>,
		);
};
