import type { IMessage, MessageAttachment } from '@rocket.chat/core-typings';
import { isQuoteAttachment } from '@rocket.chat/core-typings';
import type { Options } from '@rocket.chat/message-parser';

import { normalizeEncryptedAttachment } from './files/normalizeEncryptedAttachment';
import type { MessageWithMdEnforced } from './parseMessageTextToAstMarkdown';
import { parseMessageTextToAstMarkdown } from './parseMessageTextToAstMarkdown';
import type { AutoTranslateOptions } from '../views/room/MessageList/hooks/useAutoTranslate';

const normalizeAttachments = (attachments: MessageAttachment[], name?: string, type?: string): MessageAttachment[] =>
	attachments.map((attachment) => {
		if (isQuoteAttachment(attachment) && attachment.attachments) {
			return { ...attachment, attachments: normalizeAttachments(attachment.attachments) };
		}

		return normalizeEncryptedAttachment(attachment, name, type);
	});

export const createMessageNormalizer =
	(parseOptions: Options, autoTranslateOptions: AutoTranslateOptions) =>
	<TMessage extends IMessage>(message: TMessage): MessageWithMdEnforced => {
		const normalizedMessage = parseMessageTextToAstMarkdown(message, parseOptions, autoTranslateOptions);

		if (normalizedMessage.attachments) {
			normalizedMessage.attachments = normalizeAttachments(
				normalizedMessage.attachments,
				normalizedMessage.file?.name,
				normalizedMessage.file?.type,
			);
		}

		return normalizedMessage;
	};

export type MessageNormalizer = ReturnType<typeof createMessageNormalizer>;
