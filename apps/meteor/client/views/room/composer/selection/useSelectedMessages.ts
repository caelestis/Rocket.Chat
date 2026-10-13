import type { IMessage } from '@rocket.chat/core-typings';
import { useSyncExternalStore } from 'react';

import { Messages } from '../../../../stores';
import { selectedMessageStore } from '../../providers/SelectedMessagesProvider';

const subscribe = (callback: () => void) => selectedMessageStore.on('change', callback);
const getSnapshot = () => selectedMessageStore.getSelectedMessages().join(',');

/** The selected messages as full records from the local store, in list order. */
export const useSelectedMessages = (): IMessage[] => {
	const ids = useSyncExternalStore(subscribe, getSnapshot);
	return ids
		.split(',')
		.filter(Boolean)
		.map((id) => Messages.state.get(id))
		.filter((message): message is IMessage => !!message);
};
