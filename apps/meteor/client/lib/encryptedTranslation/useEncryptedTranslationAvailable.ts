import { usePermission, useSetting } from '@rocket.chat/ui-contexts';

/** Whether this workspace lets this person have encrypted messages translated. */
export const useEncryptedTranslationAvailable = (): boolean => {
	const autoTranslate = useSetting('AutoTranslate_Enabled', false);
	const encryptedRooms = useSetting('AutoTranslate_E2EE_Enabled', false);
	const allowed = usePermission('auto-translate');

	return autoTranslate && encryptedRooms && allowed;
};
