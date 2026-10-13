import type { IMessage, ISubscription } from '@rocket.chat/core-typings';

import type { MessageActionConfig } from '../../../lib/MessageAction';
import { useBulkSelection } from '../../../views/room/composer/selection/bulkSelection';
import { selectedMessageStore } from '../../../views/room/providers/SelectedMessagesProvider';

/** Enters selection mode with this message already ticked, for bulk forwarding or deletion. */
export const useSelectMessagesAction = (
	message: IMessage,
	{ subscription }: { subscription: ISubscription | undefined },
): MessageActionConfig | null => {
	if (!subscription) {
		return null;
	}

	return {
		id: 'select-messages',
		icon: 'check',
		label: 'Select_messages',
		context: ['message', 'message-mobile', 'threads'],
		type: 'management',
		order: 1,
		group: 'menu',
		action() {
			useBulkSelection.getState().start();
			selectedMessageStore.setIsSelecting(true);
			if (!selectedMessageStore.isSelected(message._id)) {
				selectedMessageStore.toggle(message._id);
			}
		},
	};
};
