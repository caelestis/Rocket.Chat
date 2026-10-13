import type { IMessage, IRoom } from '@rocket.chat/core-typings';
import { getUserDisplayName, isE2EEMessage } from '@rocket.chat/core-typings';

import { forwardDecryptedMessage } from './forwardDecryptedMessage';
import { fetchDecryptedFiles } from '../../../../lib/files/fetchDecryptedFiles';
import { getPermaLink } from '../../../../lib/getPermaLink';
import { getURL } from '../../../../lib/getURL';
import { prependReplies } from '../../../../lib/utils/prependReplies';

type ForwardMessagesParams = {
	messages: IMessage[];
	roomIds: IRoom['_id'][];
	useRealName: boolean;
	/** Posts plain text to the rooms, the way the forward endpoint does for permalink quotes. */
	postText: (params: { roomId: IRoom['_id'][]; text: string }) => Promise<unknown>;
};

const byTime = (a: IMessage, b: IMessage) => new Date(a.ts).getTime() - new Date(b.ts).getTime();

/**
 * Forwards any mix of messages: the unencrypted ones travel together as permalink quotes in
 * one message, each encrypted one is decrypted here and re-sent on its own, oldest first.
 */
export const forwardMessages = async ({ messages, roomIds, useRealName, postText }: ForwardMessagesParams): Promise<void> => {
	const ordered = [...messages].sort(byTime);
	const plain = ordered.filter((message) => !isE2EEMessage(message));
	const encrypted = ordered.filter(isE2EEMessage);

	if (plain.length) {
		await postText({ roomId: roomIds, text: await prependReplies('', plain) });
	}

	for await (const message of encrypted) {
		await forwardDecryptedMessage({
			quote: {
				author_name: message.alias || getUserDisplayName(message.u.name, message.u.username, useRealName),
				author_icon: getURL(`/avatar/${message.u.username}`, { full: true }),
				author_link: await getPermaLink(message._id),
				text: message.msg,
				mrkdwn_in: ['text'],
			},
			roomIds,
			files: await fetchDecryptedFiles(message),
		});
	}
};
