import type { RoomToolboxActionConfig } from '@rocket.chat/ui-contexts';
import { usePermission, useSetting } from '@rocket.chat/ui-contexts';
import { lazy, useMemo } from 'react';

import { useRoom } from '../../views/room/contexts/RoomContext';

const ScheduledMessagesTab = lazy(() => import('../../views/room/contextualBar/ScheduledMessages'));

export const useScheduledMessagesRoomAction = (): RoomToolboxActionConfig | undefined => {
	const room = useRoom();
	const enabled = useSetting('ScheduledMessages_Enabled', true);
	const allowed = usePermission('schedule-messages', room._id);

	return useMemo(() => {
		if (!enabled || !allowed) {
			return undefined;
		}
		return {
			id: 'scheduled-messages',
			groups: ['channel', 'group', 'direct', 'direct_multiple', 'team'],
			title: 'Scheduled_messages',
			icon: 'clock',
			tabComponent: ScheduledMessagesTab,
			order: 7,
		};
	}, [allowed, enabled]);
};
