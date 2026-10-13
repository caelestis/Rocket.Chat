import type { IRoom, ScheduledMessageFile, ScheduledMessagePayload } from '@rocket.chat/core-typings';

import { t } from '../../../app/utils/lib/i18n';
import type { ChatAPI } from '../chats/ChatAPI';
import { isEncryptedUpload, type EncryptedUpload, type Upload } from '../chats/Upload';
import { getEncryptedContent } from '../chats/flows/processMessageUploads';
import { e2e } from '../e2ee';
import { onClientBeforeSendMessage } from '../onClientBeforeSendMessage';

export type ScheduledDraft = {
	message: ScheduledMessagePayload;
	files: ScheduledMessageFile[];
};

const isReady = (upload: Upload): upload is Upload & { id: string; url: string } => !upload.error && !!upload.id && !!upload.url;

/**
 * Turns what sits in the composer into the exact payload the client would send right now,
 * so the server can replay it later without ever seeing plaintext: quotes become permalinks,
 * the text goes through the pre-send hooks that encrypt it, and uploads carry their own
 * encrypted metadata exactly as the multi-file confirm does.
 */
export const buildScheduledPayload = async (chat: ChatAPI, room: Pick<IRoom, '_id'>): Promise<ScheduledDraft> => {
	const text = chat.composer?.text.trim() ?? '';
	const uploads = (chat.composer?.uploads.get() ?? []).filter(isReady);

	if (!text && uploads.length === 0) {
		throw new Error(t('Scheduled_message_empty'));
	}

	if ((chat.composer?.uploads.get() ?? []).some((upload) => !isReady(upload))) {
		throw new Error(t('Scheduled_message_uploads_pending'));
	}

	const composed = await chat.data.composeMessage(text, { quotedMessages: chat.composer?.quotedMessages.get() ?? [] });
	const e2eRoom = await e2e.getInstanceByRoomId(room._id);
	const encryptedUploads = uploads.filter((upload): upload is EncryptedUpload & { id: string; url: string } => isEncryptedUpload(upload));

	if (uploads.length > 0 && e2eRoom && encryptedUploads.length === uploads.length) {
		if (!(await e2eRoom.shouldConvertSentMessages({ msg: composed.msg }))) {
			throw new Error(t('Scheduled_message_room_not_ready'));
		}

		const files = await Promise.all(
			encryptedUploads.map(async (upload) => ({
				fileId: upload.id,
				fileContent: await e2eRoom.encryptMessageContent(upload.metadataForEncryption),
			})),
		);
		const content = await getEncryptedContent(encryptedUploads, e2eRoom, composed.msg);

		return { message: { _id: composed._id, tmid: composed.tmid, t: 'e2e', msg: '', content }, files };
	}

	const {
		e2e: _clientOnly,
		isEditing: _editing,
		...prepared
	} = await onClientBeforeSendMessage({
		_id: composed._id,
		rid: room._id,
		tmid: composed.tmid,
		msg: composed.msg,
	});

	return {
		message: {
			_id: prepared._id,
			// The E2EE hook moves the text into `content` and drops `msg`; the payload still needs the field.
			msg: prepared.msg ?? '',
			tmid: prepared.tmid,
			...(prepared.t === 'e2e' && { t: 'e2e' as const, content: prepared.content }),
			...(prepared.e2eMentions && { e2eMentions: prepared.e2eMentions }),
		},
		files: uploads.map((upload) => ({ fileId: upload.id, fileName: upload.file.name, description: upload.altText || undefined })),
	};
};
