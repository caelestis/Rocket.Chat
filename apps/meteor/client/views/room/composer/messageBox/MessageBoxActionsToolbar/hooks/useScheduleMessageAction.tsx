import type { IRoom } from '@rocket.chat/core-typings';
import type { GenericMenuItemProps } from '@rocket.chat/ui-client';
import { usePermission, useSetModal, useSetting, useToastMessageDispatch, useTranslation } from '@rocket.chat/ui-contexts';

import { scheduleComposerMessage } from '../../../../../../lib/scheduledMessages/scheduleComposerMessage';
import { useChat } from '../../../../contexts/ChatContext';
import ScheduleMessageModal from '../../../../modals/ScheduleMessageModal';

export const useScheduleMessageAction = (disabled: boolean, room: IRoom): GenericMenuItemProps | undefined => {
	const t = useTranslation();
	const setModal = useSetModal();
	const dispatchToastMessage = useToastMessageDispatch();
	const chat = useChat();
	const enabled = useSetting('ScheduledMessages_Enabled', true);
	const allowed = usePermission('schedule-messages', room._id);

	if (!enabled || !allowed || !chat) {
		return undefined;
	}

	return {
		id: 'schedule-message',
		content: t('Send_later'),
		icon: 'clock',
		disabled,
		onClick: () => {
			if (!chat.composer?.text.trim() && !chat.composer?.uploads.get().length) {
				dispatchToastMessage({ type: 'warning', message: t('Scheduled_message_empty') });
				return;
			}
			setModal(
				<ScheduleMessageModal
					onClose={() => setModal(null)}
					onConfirm={async (when) => {
						try {
							await scheduleComposerMessage(chat, room, when);
							dispatchToastMessage({ type: 'success', message: t('Scheduled_message_saved') });
							setModal(null);
						} catch (error) {
							dispatchToastMessage({ type: 'error', message: error });
						}
					}}
				/>,
			);
		},
	};
};
