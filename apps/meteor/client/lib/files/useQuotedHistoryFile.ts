import type { FileAttachmentProps, IUpload } from '@rocket.chat/core-typings';
import { useEndpoint, useStream, useUserId } from '@rocket.chat/ui-contexts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { normalizeEncryptedAttachment } from './normalizeEncryptedAttachment';
import { Subscriptions } from '../../stores';
import { useE2EEState } from '../../views/room/hooks/useE2EEState';
import { e2e } from '../e2ee';
import { createSha256HashFromText } from '../e2ee/helper';

type FileMetadata = Pick<IUpload, '_id' | 'encryption' | 'name' | 'type' | 'hashes'>;

const previousQuote = async (link: string | undefined, { title, size }: FileAttachmentProps) => {
	if (!link || !title || typeof size !== 'number') {
		return;
	}
	try {
		const ids = new URL(link).searchParams.getAll('msg');
		if (ids.length === 1 && ids[0]) {
			return { messageId: ids[0], size, nameHash: await createSha256HashFromText(title) };
		}
	} catch {
		// A historical link may no longer be a valid URL.
	}
};

/** A quote can have been encrypted before its source was migrated. Resolve the reference only for the reader, without editing the quote. */
export const useQuotedHistoryFile = (sourceId: string, attachment: FileAttachmentProps, quoteLink?: string): FileAttachmentProps => {
	const resolve = useEndpoint('POST', '/v1/e2e.resolveHistoryFiles');
	const uid = useUserId();
	const ready = useE2EEState() === 'READY';
	const subscribe = useStream('notify-room');
	const { data, refetch } = useQuery({
		queryKey: ['quotedHistoryFile', uid, sourceId, quoteLink],
		queryFn: async () => resolve({ fileIds: [sourceId], previous: await previousQuote(quoteLink, attachment) }),
		enabled: ready && !!uid,
		retry: false,
		gcTime: 0,
	});
	const file = data?.files[0];
	const watchRoom = data?.watchRoom;

	useEffect(() => {
		if (!watchRoom || !ready) {
			return;
		}
		return subscribe(`${watchRoom}/messagesImported`, () => {
			void refetch({ cancelRefetch: false });
		});
	}, [watchRoom, ready, subscribe, refetch]);

	const oldKeys = Subscriptions.use((state) => file && state.find((sub) => sub.rid === file.rid)?.oldRoomKeys);
	const keyId = file?.content.algorithm === 'rc.v2.aes-sha2' ? file.content.kid : undefined;
	const hasKey = keyId && oldKeys?.some(({ e2eKeyId }) => e2eKeyId === keyId);
	const [metadata, setMetadata] = useState<FileMetadata>();

	useEffect(() => {
		if (!file || !ready || !hasKey) {
			setMetadata(undefined);
			return;
		}
		let active = true;
		const read = async () => {
			const room = await e2e.getInstanceByRoomId(file.rid);
			if (!room) {
				return;
			}
			await room.refreshOldRoomKeys(oldKeys);
			const upload = await room.decryptContent<FileMetadata & { content: typeof file.content }>({ _id: file._id, content: file.content });
			if (active && upload.encryption) {
				setMetadata(upload);
			}
		};
		void read().catch(() => undefined);
		return () => {
			active = false;
		};
	}, [file, ready, hasKey, oldKeys]);

	if (!file || !ready || !hasKey || metadata?._id !== file._id || !metadata.encryption) {
		return attachment;
	}
	return normalizeEncryptedAttachment(
		{
			...attachment,
			fileId: file._id,
			title: metadata.name ?? attachment.title,
			title_link: file.path,
			...('image_url' in attachment && { image_url: file.path }),
			...('audio_url' in attachment && { audio_url: file.path }),
			...('video_url' in attachment && { video_url: file.path }),
			encryption: metadata.encryption,
			hashes: metadata.hashes,
		},
		metadata.name,
		metadata.type,
	);
};
