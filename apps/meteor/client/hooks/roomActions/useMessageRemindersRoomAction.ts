import type { RoomToolboxActionConfig } from '@rocket.chat/ui-contexts';
import { useSetting } from '@rocket.chat/ui-contexts';
import { lazy, useMemo } from 'react';

const MessageRemindersTab = lazy(() => import('../../views/room/contextualBar/MessageReminders'));

export const useMessageRemindersRoomAction = (): RoomToolboxActionConfig | undefined => {
	const enabled = useSetting('MessageReminders_Enabled', true);

	return useMemo(() => {
		if (!enabled) {
			return undefined;
		}
		return {
			id: 'message-reminders',
			groups: ['channel', 'group', 'direct', 'direct_multiple', 'team'],
			title: 'Message_reminders',
			icon: 'bell',
			tabComponent: MessageRemindersTab,
			order: 8,
		};
	}, [enabled]);
};
