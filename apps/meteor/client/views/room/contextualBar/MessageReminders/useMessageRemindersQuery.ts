import type { IRoom, MessageReminderGroup } from '@rocket.chat/core-typings';
import { useEndpoint } from '@rocket.chat/ui-contexts';
import { useInfiniteQuery } from '@tanstack/react-query';

const PAGE_SIZE = 20;

/** Root key: any change to a reminder refreshes every list, in rooms and on the page. */
export const messageRemindersQueryKey = ['message-reminders'] as const;

export const useMessageRemindersQuery = (group: MessageReminderGroup, rid?: IRoom['_id']) => {
	const list = useEndpoint('GET', '/v1/messageReminders.list');

	return useInfiniteQuery({
		queryKey: [...messageRemindersQueryKey, group, rid ?? 'all'],
		initialPageParam: 0,
		queryFn: async ({ pageParam: offset }) => list({ group, offset, count: PAGE_SIZE, ...(rid && { roomId: rid }) }),
		getNextPageParam: (last) => (last.offset + last.count < last.total ? last.offset + last.count : undefined),
		select: (data) => ({ items: data.pages.flatMap((page) => page.reminders), total: data.pages[0]?.total ?? 0 }),
		refetchInterval: 30_000,
		refetchOnWindowFocus: true,
	});
};
