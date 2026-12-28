import type { IMessage, ISubscription } from '@rocket.chat/core-typings';
import { useToastMessageDispatch } from '@rocket.chat/ui-contexts';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { MessageActionConfig } from '../../../lib/MessageAction';
import { canTranslateEncryptedMessage, translateEncryptedMessage } from '../../../lib/encryptedTranslation/translateEncryptedMessage';
import { useEncryptedTranslationsStore } from '../../../lib/encryptedTranslation/translationsStore';
import { useEncryptedTranslationAvailable } from '../../../lib/encryptedTranslation/useEncryptedTranslationAvailable';

/** Translates one encrypted message for the reader, who is the only one to see the result. */
export const useTranslateEncryptedMessageAction = (
	message: IMessage,
	{ subscription }: { subscription: ISubscription | undefined },
): MessageActionConfig | null => {
	const { t } = useTranslation();
	const available = useEncryptedTranslationAvailable();
	const dispatchToastMessage = useToastMessageDispatch();

	const translatable = useMemo(() => canTranslateEncryptedMessage(message), [message]);
	const alreadyShown = useEncryptedTranslationsStore((state) => {
		const translation = state.byMessage[message._id];
		return translation?.status === 'done' && !translation.unchanged;
	});

	if (!available || !subscription || !translatable || alreadyShown) {
		return null;
	}

	return {
		id: 'translate-encrypted-message',
		icon: 'language',
		label: 'Translate',
		context: ['message', 'message-mobile', 'threads'],
		type: 'interaction',
		order: 90,
		group: 'menu',
		async action() {
			try {
				await translateEncryptedMessage(message);
				const translation = useEncryptedTranslationsStore.getState().byMessage[message._id];
				if (translation?.status === 'done' && translation.unchanged) {
					dispatchToastMessage({ type: 'info', message: t('Encrypted_translation_same_language') });
				}
			} catch (error) {
				dispatchToastMessage({ type: 'error', message: error });
			}
		},
	};
};
