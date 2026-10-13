import { getUserDisplayName, isE2EEMessage } from '@rocket.chat/core-typings';
import type { IMessage, MessageMention, MessageQuoteAttachment } from '@rocket.chat/core-typings';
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
	MultiSelect,
} from '@rocket.chat/fuselage';
import { useClipboard } from '@rocket.chat/fuselage-hooks';
import { useUserDisplayName } from '@rocket.chat/ui-client';
import { useEndpoint, useSetting, useToastMessageDispatch, useUserAvatarPath } from '@rocket.chat/ui-contexts';
import { useMutation } from '@tanstack/react-query';
import { memo, useId } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { forwardMessages } from './forwardMessages';
import UserAndRoomAutoCompleteMultiple from '../../../../components/UserAndRoomAutoCompleteMultiple';
import UserAvatarChip from '../../../../components/UserAutoCompleteMultiple/UserAvatarChip';
import { QuoteAttachment } from '../../../../components/message/content/attachments/QuoteAttachment';

export type DMRecipient = MessageMention & { username: string };

type ForwardMessageProps = {
	onClose: () => void;
	/** Called once the messages were forwarded, before the dialog closes. */
	onForwarded?: () => void;
	/** Link of the single message being forwarded; omitted when several are. */
	permalink?: string;
	messages: IMessage[];
	dmRecipients?: {
		users: DMRecipient[];
		forward: (users: DMRecipient[]) => Promise<unknown>;
	};
};

const ForwardMessageModal = ({ onClose, onForwarded, permalink, messages, dmRecipients }: ForwardMessageProps) => {
	const { t } = useTranslation();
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
			dmUsernames: dmRecipients?.users.map(({ username }) => username) ?? [],
		},
	});

	const rooms = watch('rooms');
	const dmUsernames = watch('dmUsernames');
	const hasRecipients = dmRecipients ? dmUsernames.length > 0 : rooms.length > 0;
	const sendMessage = useEndpoint('POST', '/v1/chat.postMessage');

	const encrypted = isE2EEMessage(message);
	const displayName = useUserDisplayName(message.u);

	const sendMessageMutation = useMutation({
		mutationFn: async () => {
			if (dmRecipients) {
				return dmRecipients.forward(dmRecipients.users.filter(({ username }) => dmUsernames.includes(username)));
			}

			return forwardMessages({ messages, roomIds: rooms, useRealName, postText: sendMessage });
		},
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
							{dmRecipients ? (
								<Controller
									name='dmUsernames'
									control={control}
									render={({ field: { name, value, onChange } }) => (
										<MultiSelect
											id={usersAndRoomsField}
											aria-describedby={`${usersAndRoomsField}-hint`}
											name={name}
											value={value}
											options={dmRecipients.users.map(({ username, name }) => [
												username,
												getUserDisplayName(name, username, useRealName) ?? username,
											])}
											onChange={onChange}
											renderSelected={({ value, label, onMouseDown, onClick }) => (
												<UserAvatarChip
													key={value}
													username={String(value)}
													name={label ? String(label) : undefined}
													onMouseDown={onMouseDown}
													onClick={onClick}
												/>
											)}
										/>
									)}
								/>
							) : (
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
							)}
						</FieldRow>
						{!hasRecipients && (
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
					<Button
						disabled={!hasRecipients}
						loading={sendMessageMutation.isPending}
						onClick={() => sendMessageMutation.mutate()}
						variant='primary'
					>

						{t('Forward')}
					</Button>
				</ButtonGroup>
			</ModalFooter>
		</Modal>
	);
};

export default memo(ForwardMessageModal);
