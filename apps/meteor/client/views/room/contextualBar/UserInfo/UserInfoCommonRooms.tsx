import type { IUser } from '@rocket.chat/core-typings';
import { Box } from '@rocket.chat/fuselage';
import { InfoPanelField, InfoPanelLabel, InfoPanelSection, InfoPanelText } from '@rocket.chat/ui-client';
import { useEndpoint } from '@rocket.chat/ui-contexts';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { RoomIcon } from '../../../../components/RoomIcon';
import { usersQueryKeys } from '../../../../lib/queryKeys';
import { roomCoordinator } from '../../../../lib/rooms/roomCoordinator';

type UserInfoCommonRoomsProps = {
	uid: IUser['_id'];
};

/** The channels, groups and teams the viewer shares with the person whose profile is open. */
const UserInfoCommonRooms = ({ uid }: UserInfoCommonRoomsProps) => {
	const { t } = useTranslation();
	const getCommonRooms = useEndpoint('GET', '/v1/users.commonRooms');
	const { data, isSuccess } = useQuery({
		queryKey: [...usersQueryKeys.all, 'common-rooms', uid] as const,
		queryFn: () => getCommonRooms({ userId: uid }),
		staleTime: 60 * 1000,
	});

	if (!isSuccess) {
		return null;
	}

	return (
		<InfoPanelSection>
			<InfoPanelField>
				<InfoPanelLabel>{t('Rooms_in_common_count', { count: data.rooms.length })}</InfoPanelLabel>
				{data.rooms.length === 0 && <InfoPanelText>{t('No_rooms_in_common')}</InfoPanelText>}
				{data.rooms.length > 0 && (
					<Box is='ul' display='flex' flexDirection='column' gap={8} marginBlock={8} fontScale='p2'>
						{data.rooms.map((room) => (
							<Box is='li' key={room._id} display='flex' alignItems='center' gap={4} minWidth={0}>
								<RoomIcon room={room} />
								<Box is='a' withTruncatedText href={roomCoordinator.getRouteLink(room.t, { rid: room._id, name: room.name }) || undefined}>
									{room.fname || room.name}
								</Box>
							</Box>
						))}
					</Box>
				)}
			</InfoPanelField>
		</InfoPanelSection>
	);
};

export default UserInfoCommonRooms;
