import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

export type RoomIdentityProps = {
	avatar: ReactNode;
	icon?: ReactNode;
	/** What the list has to say about the room besides its name */
	note?: ReactNode;
	/** The room name */
	children: ReactNode;
};

/**
 * A room's avatar, type icon and name in a table cell, with a note about the room underneath.
 * The name is cut with an ellipsis when it does not fit; the note takes the lines it needs.
 */
const RoomIdentity = ({ avatar, icon, note, children }: RoomIdentityProps) => (
	<Box display='flex' alignItems='center' gap={8}>
		<Box flexShrink={0}>{avatar}</Box>
		<Box display='flex' flexDirection='column' flexGrow={1} flexShrink={1} flexBasis='0%' overflow='hidden'>
			<Box display='flex' alignItems='center' gap={4} color='hint' withTruncatedText>
				{icon}
				<Box fontScale='p2m' color='default' title={typeof children === 'string' ? children : undefined} withTruncatedText>
					{children}
				</Box>
			</Box>
			{note && (
				<Box fontScale='c1' color='hint'>
					{note}
				</Box>
			)}
		</Box>
	</Box>
);

export default RoomIdentity;
