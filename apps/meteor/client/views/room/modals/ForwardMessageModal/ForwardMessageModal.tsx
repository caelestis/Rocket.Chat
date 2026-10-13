import type { IMessage, MessageQuoteAttachment } from '@rocket.chat/core-typings';
import { isE2EEMessage } from '@rocket.chat/core-typings';
import {
	Modal,
	Field,
	FieldGroup,
	FieldLabel,
	FieldRow,
	FieldHint,
	ButtonGroup,
	Button,
	ModalHeader,
	ModalTitle,
	ModalClose,
	ModalContent,
	ModalFooter,
} from '@rocket.chat/fuselage';
import { useClipboard } from '@rocket.chat/fuselage-hooks';
import { useUserDisplayName } from '@rocket.chat/ui-client';
import { useTranslation, useEndpoint, useToastMessageDispatch, useUserAvatarPath, useSetting } from '@rocket.chat/ui-contexts';
import { useMutation } from '@tanstack/react-query';
import { memo, useId } from 'react';
import { useForm, Controller } from 'react-hook-form';

import { forwardMessages } from './forwardMessages';
import UserAndRoomAutoCompleteMultiple from '../../../../components/UserAndRoomAutoCompleteMultiple';
import { QuoteAttachment } from '../../../../components/message/content/attachments/QuoteAttachment';

type ForwardMessageProps = {
	onClose: () => void;
	/** Called once the messages were forwarded, before the dialog closes. */
	onForwarded?: () => void;
	/** Link of the single message being forwarded; omitted when several are. */
	permalink?: string;
	messages: IMessage[];
};

const ForwardMessageModal = ({ onClose, onForwarded, permalink, messages }: ForwardMessageProps) => {
	const t = useTranslation();
	const getUserAvatarPath = useUserAvatarPath();
	const dispatchToastMessage = useToastMessageDispatch();
	const useRealName = useSetting('UI_Use_Real_Name', false);
	const { copy, hasCopied } = useClipboard(permalink ?? '');
	const [message] = messages;
	const single = messages.length === 1;
	const usersAndRoomsField = useId();

	const { control, watch } = useForm({
		defaultValues: {
			rooms: [],
		},
	});

	const rooms = watch('rooms');
	const sendMessage = useEndpoint('POST', '/v1/chat.postMessage');

	const encrypted = isE2EEMessage(message);
	const displayName = useUserDisplayName(message.u);

	const sendMessageMutation = useMutation({
		mutationFn: async () => forwardMessages({ messages, roomIds: rooms, useRealName, postText: sendMessage }),
		onSuccess: () => {
			dispatchToastMessage({ type: 'success', message: t('Message_has_been_forwarded') });
			onForwarded?.();
		},
		onError: (error: any) => {
			dispatchToastMessage({ type: 'error', message: error });
		},
		onSettled: () => {
			onClose();
		},
	});

	const avatarUrl = getUserAvatarPath(message.u.username);

	const attachment = {
		author_name: String(displayName),
		author_link: '',
		author_icon: avatarUrl,
		message_link: '',
		text: message.msg,
		...(!encrypted && { attachments: message.attachments as MessageQuoteAttachment[] }),
		md: message.md,
	};

	const handleCopy = (): void => {
		if (!hasCopied) {
			copy();
		}
	};

	return (
		<Modal>
			<ModalHeader>
				<ModalTitle>{t('Forward_message')}</ModalTitle>
				<ModalClose onClick={onClose} title={t('Close')} />
			</ModalHeader>
			<ModalContent>
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor={usersAndRoomsField}>{t('Person_Or_Channel')}</FieldLabel>
						<FieldRow>
							<Controller
								name='rooms'
								control={control}
								render={({ field: { name, value, onChange } }) => (
									<UserAndRoomAutoCompleteMultiple
										id={usersAndRoomsField}
										aria-describedby={`${usersAndRoomsField}-hint`}
										name={name}
										value={value}
										limit={25}
										onChange={onChange}
									/>
								)}
							/>
						</FieldRow>
						{!rooms.length && (
							<FieldHint id={`${usersAndRoomsField}-hint`}>{t('Select_atleast_one_channel_to_forward_the_messsage_to')}</FieldHint>
						)}
					</Field>
					<Field>
						{single ? (
							<QuoteAttachment attachment={attachment} />
						) : (
							<FieldHint>{t('Forward__count__messages', { count: messages.length })}</FieldHint>
						)}
						{messages.some(isE2EEMessage) && <FieldHint>{t('Forward_encrypted_message_hint')}</FieldHint>}
					</Field>
				</FieldGroup>
			</ModalContent>
			<ModalFooter>
				<ButtonGroup>
					{single && permalink && (
						<Button onClick={handleCopy} disabled={hasCopied}>
							{hasCopied ? t('Copied') : t('Copy_Link')}
						</Button>
					)}
					<Button disabled={!rooms.length} loading={sendMessageMutation.isPending} onClick={() => sendMessageMutation.mutate()} primary>
						{t('Forward')}
					</Button>
				</ButtonGroup>
			</ModalFooter>
		</Modal>
	);
};

export default memo(ForwardMessageModal);
