import { Base64 } from '@rocket.chat/base64';
import type { MessageAttachmentBase } from '@rocket.chat/core-typings';
import { isFileImageAttachment, isFileAttachment, isFileAudioAttachment, isFileVideoAttachment } from '@rocket.chat/core-typings';

export const normalizeEncryptedAttachment = <T extends MessageAttachmentBase>(attachment: T, name?: string, type?: string): T => {
	if (!attachment.encryption || !isFileAttachment(attachment)) {
		return attachment;
	}

	const key = Base64.encode(
		JSON.stringify({
			...attachment.encryption,
			name: name && String.fromCharCode(...new TextEncoder().encode(name)),
			type,
		}),
	);
	const link = (path: string) => (path.startsWith('/file-decrypt/') ? path : `/file-decrypt${path}?key=${encodeURIComponent(key)}`);

	return {
		...attachment,
		...(attachment.title_link && { title_link: link(attachment.title_link) }),
		...(isFileImageAttachment(attachment) && { image_url: link(attachment.image_url) }),
		...(isFileAudioAttachment(attachment) && { audio_url: link(attachment.audio_url) }),
		...(isFileVideoAttachment(attachment) && { video_url: link(attachment.video_url) }),
	};
};
