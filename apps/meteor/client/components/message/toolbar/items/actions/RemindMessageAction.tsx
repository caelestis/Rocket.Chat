import type { IMessage, ISubscription } from '@rocket.chat/core-typings';
import { useSetting } from '@rocket.chat/ui-contexts';
import { useTranslation } from 'react-i18next';

import MessageToolbarItem from '../../MessageToolbarItem';
import { useOpenRemindMessageModal } from '../../hooks/useOpenRemindMessageModal';

export type RemindMessageActionProps = {
	message: IMessage;
	subscription: ISubscription | undefined;
};

const RemindMessageAction = ({ message, subscription }: RemindMessageActionProps) => {
	const { t } = useTranslation();
	const enabled = useSetting('MessageReminders_Enabled', true);
	const openModal = useOpenRemindMessageModal(message);

	if (!enabled || !subscription) {
		return null;
	}

	return <MessageToolbarItem id='remind-message' icon='bell' title={t('Remind_me_about_this')} onClick={openModal} />;
};

export default RemindMessageAction;
