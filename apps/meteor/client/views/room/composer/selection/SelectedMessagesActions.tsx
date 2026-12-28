import { Button } from '@rocket.chat/fuselage';
import { GenericModal } from '@rocket.chat/ui-client';
import { useSetModal, useToastMessageDispatch } from '@rocket.chat/ui-contexts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useBulkSelection } from './bulkSelection';
import { useSelectedMessages } from './useSelectedMessages';
import { deleteMessages, planMessageDeletion } from '../../../../lib/chats/deleteMessages';
import { useChat } from '../../contexts/ChatContext';
import ForwardMessageModal from '../../modals/ForwardMessageModal';
import { selectedMessageStore } from '../../providers/SelectedMessagesProvider';

/** Bulk actions over the current message selection: forward, delete, or leave selection mode. */
const SelectedMessagesActions = () => {
	const { t } = useTranslation();
	const chat = useChat();
	const setModal = useSetModal();
	const dispatchToastMessage = useToastMessageDispatch();
	const messages = useSelectedMessages();
	const [busy, setBusy] = useState(false);

	const finish = () => {
		setModal(null);
		useBulkSelection.getState().stop();
		selectedMessageStore.reset();
	};

	const forward = () => {
		setModal(<ForwardMessageModal messages={messages} onClose={() => setModal(null)} onForwarded={finish} />);
	};

	const remove = async () => {
		if (!chat) {
			return;
		}
		const { deletable, skipped } = await planMessageDeletion(chat, messages);
		if (!deletable.length) {
			dispatchToastMessage({ type: 'warning', message: t('Message_deleting_blocked') });
			return;
		}

		setModal(
			<GenericModal
				variant='danger'
				title={t('Delete__count__messages', { count: deletable.length })}
				confirmText={t('Delete')}
				onCancel={() => setModal(null)}
				onClose={() => setModal(null)}
				onConfirm={async () => {
					setBusy(true);
					try {
						const { deleted, failed } = await deleteMessages(chat, deletable);
						dispatchToastMessage({ type: failed ? 'warning' : 'success', message: t('__count__messages_deleted', { count: deleted }) });
						finish();
					} finally {
						setBusy(false);
					}
				}}
			>
				{t('Delete_messages_confirmation')}
				{skipped.length > 0 && ` ${t('__count__selected_messages_cannot_be_deleted', { count: skipped.length })}`}
			</GenericModal>,
		);
	};

	return (
		<>
			<Button icon='arrow-forward' size='small' disabled={messages.length === 0 || busy} onClick={forward}>
				{t('Forward')}
			</Button>
			<Button icon='trash' size='small' variant='danger' disabled={messages.length === 0 || busy} onClick={remove}>
				{t('Delete')}
			</Button>
			<Button size='small' onClick={finish}>
				{t('Done')}
			</Button>
		</>
	);
};

export default SelectedMessagesActions;
