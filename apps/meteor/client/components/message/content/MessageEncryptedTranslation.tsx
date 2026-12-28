import type { IMessage } from '@rocket.chat/core-typings';
import { Box, Icon, IconButton, Skeleton } from '@rocket.chat/fuselage';
import { parse } from '@rocket.chat/message-parser';
import { useUserId } from '@rocket.chat/ui-contexts';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import {
	canTranslateEncryptedMessage,
	translateEncryptedMessage,
	translationSourceOf,
} from '../../../lib/encryptedTranslation/translateEncryptedMessage';
import { useEncryptedTranslationsStore } from '../../../lib/encryptedTranslation/translationsStore';
import { useEncryptedTranslationAvailable } from '../../../lib/encryptedTranslation/useEncryptedTranslationAvailable';
import MessageContentBody from '../MessageContentBody';

type MessageEncryptedTranslationProps = {
	message: IMessage;
};

/**
 * The translation of an encrypted message, shown under it to the reader who has it. In a
 * room translated automatically it also asks for the translation of what others wrote.
 */
const MessageEncryptedTranslation = ({ message }: MessageEncryptedTranslationProps) => {
	const { t } = useTranslation();
	const uid = useUserId();
	const available = useEncryptedTranslationAvailable();
	const stored = useEncryptedTranslationsStore((state) => state.byMessage[message._id]);
	const automatic = useEncryptedTranslationsStore((state) => !!state.autoRooms[message.rid]);
	const clear = useEncryptedTranslationsStore((state) => state.clear);

	const source = useMemo(() => translationSourceOf(message), [message]);
	const translation = stored?.source === source ? stored : undefined;
	const wanted = available && automatic && !translation && message.u._id !== uid && canTranslateEncryptedMessage(message);

	useEffect(() => {
		if (wanted) {
			void translateEncryptedMessage(message, { auto: true });
		}
	}, [wanted, message]);

	const tokens = useMemo(
		() => (translation?.status === 'done' && !translation.unchanged ? parse(translation.text, { emoticons: true }) : undefined),
		[translation],
	);

	if (!translation) {
		return null;
	}

	// What the room translates by itself stays out of the way unless there is something to read.
	if (translation.status === 'done' ? translation.unchanged : translation.auto) {
		return null;
	}

	return (
		<Box
			is='section'
			aria-label={t('Translation')}
			marginBlockStart={8}
			paddingInline={12}
			paddingBlock={8}
			borderRadius='small'
			borderWidth='default'
			borderColor='extra-light'
			backgroundColor='surface-tint'
			maxWidth='x600'
		>
			<Box display='flex' alignItems='center' justifyContent='space-between' marginBlockEnd={4}>
				<Box display='flex' alignItems='center' gap={4} fontScale='c2' color='hint'>
					<Icon name='language' size='x16' />
					{t('Translation')} · {t('Transcription_only_visible_to_you')}
				</Box>
				<IconButton icon='cross' size='tiny' title={t('Hide_translation')} onClick={() => clear(message._id)} />
			</Box>
			{translation.status === 'pending' && <Skeleton width='80%' />}
			{translation.status === 'error' && (
				<Box fontScale='p2' color='danger'>
					{translation.error}
				</Box>
			)}
			{tokens && <MessageContentBody md={tokens} mentions={message.mentions} channels={message.channels} />}
		</Box>
	);
};

export default MessageEncryptedTranslation;
