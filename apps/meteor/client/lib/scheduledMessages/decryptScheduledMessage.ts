import type { FileProp, IMessage, IScheduledMessage, MessageAttachment, Serialized } from '@rocket.chat/core-typings';

import { getFileExtension } from '../../../lib/utils/getFileExtension';
import { e2e } from '../e2ee';

export type ReadableScheduledMessage = {
	text: string;
	attachments: MessageAttachment[];
	fileNames: string[];
	decrypted: boolean;
};

/** Reads a scheduled message back the way the author's client sees any message of the room. */
export const decryptScheduledMessage = async (
	record: Serialized<IScheduledMessage> | IScheduledMessage,
): Promise<ReadableScheduledMessage> => {
	const { message } = record;
	const plainFileNames = record.files.map((file) => file.fileName).filter((name): name is string => !!name);

	if (message.t !== 'e2e' || !message.content) {
		return { text: message.msg, attachments: [], fileNames: plainFileNames, decrypted: true };
	}

	const e2eRoom = await e2e.getInstanceByRoomId(record.rid);
	if (!e2eRoom) {
		return { text: '', attachments: [], fileNames: plainFileNames, decrypted: false };
	}

	try {
		const decrypted = await e2eRoom.decryptMessage({
			_id: message._id,
			rid: record.rid,
			msg: '',
			t: 'e2e',
			e2e: 'pending',
			content: message.content,
		} as IMessage);

		return {
			text: decrypted.msg ?? '',
			attachments: decrypted.attachments ?? [],
			fileNames: (decrypted.attachments ?? []).map((attachment) => attachment.title).filter((title): title is string => !!title),
			decrypted: true,
		};
	} catch {
		return { text: '', attachments: [], fileNames: plainFileNames, decrypted: false };
	}
};

/** Re-encrypts an edited text with the room key, keeping the files the schedule already carries. */
export const reencryptScheduledText = async (
	record: Serialized<IScheduledMessage> | IScheduledMessage,
	readable: ReadableScheduledMessage,
	text: string,
): Promise<IScheduledMessage['message']> => {
	const { message } = record;

	if (message.t !== 'e2e') {
		return { ...message, msg: text };
	}

	const e2eRoom = await e2e.getInstanceByRoomId(record.rid);
	if (!e2eRoom) {
		throw new Error('error-room-key-missing');
	}

	const files: FileProp[] = readable.attachments
		.map((attachment) =>
			'fileId' in attachment && attachment.fileId
				? { _id: attachment.fileId, name: attachment.title ?? '', type: '', size: 0, format: getFileExtension(attachment.title ?? '') }
				: undefined,
		)
		.filter((file): file is FileProp => !!file);

	const content = await e2eRoom.encryptMessageContent({
		msg: text,
		...(readable.attachments.length && { attachments: readable.attachments, files, file: files[0] }),
	});

	return { ...message, msg: '', t: 'e2e', content };
};
