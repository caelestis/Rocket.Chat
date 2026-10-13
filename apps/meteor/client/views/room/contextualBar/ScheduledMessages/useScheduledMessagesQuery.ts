import type { IRoom } from '@rocket.chat/core-typings';
import { useEndpoint } from '@rocket.chat/ui-contexts';
import { useQuery } from '@tanstack/react-query';

export const scheduledMessagesQueryKey = (rid: IRoom['_id']) => ['rooms', rid, 'scheduled-messages'] as const;

export const useScheduledMessagesQuery = (rid: IRoom['_id']) => {
	const list = useEndpoint('GET', '/v1/scheduledMessages.list');

	return useQuery({
		queryKey: scheduledMessagesQueryKey(rid),
		queryFn: async () => (await list({ roomId: rid })).scheduledMessages,
		refetchInterval: 30_000,
		refetchOnWindowFocus: true,
	});
};
