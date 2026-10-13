import type { IMessage } from '@rocket.chat/core-typings';

import type { ChatAPI } from './ChatAPI';

export type DeletePlan = { deletable: IMessage[]; skipped: IMessage[] };

/** Splits a selection into what this user may delete here and what the rules forbid. */
export const planMessageDeletion = async (chat: ChatAPI, messages: IMessage[]): Promise<DeletePlan> => {
	const plan: DeletePlan = { deletable: [], skipped: [] };
	for await (const message of messages) {
		((await chat.data.canDeleteMessage(message)) ? plan.deletable : plan.skipped).push(message);
	}
	return plan;
};

/** Deletes the given messages one by one and reports how many went through. */
export const deleteMessages = async (chat: ChatAPI, messages: IMessage[]): Promise<{ deleted: number; failed: number }> => {
	let deleted = 0;
	let failed = 0;
	for await (const message of messages) {
		try {
			await chat.data.deleteMessage(message);
			deleted += 1;
		} catch {
			failed += 1;
		}
	}
	return { deleted, failed };
};
