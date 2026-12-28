import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import type { RoomToolboxActionConfig } from '@rocket.chat/ui-contexts';
import { useToastMessageDispatch } from '@rocket.chat/ui-contexts';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { useEncryptedTranslationsStore } from '../../lib/encryptedTranslation/translationsStore';
import { useEncryptedTranslationAvailable } from '../../lib/encryptedTranslation/useEncryptedTranslationAvailable';
import { useRoom } from '../../views/room/contexts/RoomContext';

/**
 * Turns on, for this browser, the translation of what others write in an encrypted room.
 * The server cannot auto-translate such a room, so the choice is the reader's own.
 */
export const useEncryptedAutoTranslateRoomAction = (): RoomToolboxActionConfig | undefined => {
	const { t } = useTranslation();
	const room = useRoom();
	const available = useEncryptedTranslationAvailable();
	const dispatchToastMessage = useToastMessageDispatch();
	const automatic = useEncryptedTranslationsStore((state) => !!state.autoRooms[room._id]);
	const setAuto = useEncryptedTranslationsStore((state) => state.setAuto);

	const action = useStableCallback(() => {
		setAuto(room._id, !automatic);
		dispatchToastMessage({
			type: 'success',
			message: automatic ? t('Encrypted_auto_translate_disabled') : t('Encrypted_auto_translate_enabled'),
		});
	});

	return useMemo((): RoomToolboxActionConfig | undefined => {
		if (!available || !room.encrypted) {
			return undefined;
		}

		return {
			id: 'encrypted-auto-translate',
			groups: ['group', 'direct', 'direct_multiple', 'team'],
			title: automatic ? 'Encrypted_auto_translate_turn_off' : 'Encrypted_auto_translate_turn_on',
			icon: 'language',
			order: 15,
			action,
			type: 'organization',
		};
	}, [available, room.encrypted, automatic, action]);
};
