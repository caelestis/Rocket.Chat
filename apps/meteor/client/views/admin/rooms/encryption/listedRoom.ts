import type { Serialized } from '@rocket.chat/core-typings';
import type { Keys as IconName } from '@rocket.chat/icons';
import type { OperationResult } from '@rocket.chat/rest-typings';

/** What every list of the room encryption administration tells about a room. */
export type ListedRoom = Pick<
	Serialized<OperationResult<'GET', '/v1/e2e.unencryptedRooms'>>['rooms'][number],
	'_id' | 't' | 'name' | 'fname' | 'usernames' | 'teamMain' | 'prid' | 'avatarETag' | 'usersCount' | 'lm' | 'membersWithKeys' | 'blocker'
>;

export type EncryptionBlocker = NonNullable<ListedRoom['blocker']>;

/** Direct messages have no name of their own, so they are named after the people in them. */
export const getRoomDisplayName = ({ t, usernames, fname, name }: Pick<ListedRoom, 't' | 'usernames' | 'fname' | 'name'>): string =>
	(t === 'd' && usernames?.join(' x ')) || fname || name || '';

export const getRoomIconName = ({
	t,
	prid,
	teamMain,
	usernames,
	blocker,
}: Pick<ListedRoom, 't' | 'prid' | 'teamMain' | 'usernames' | 'blocker'>): IconName => {
	if (prid) {
		return 'discussion';
	}

	if (teamMain) {
		return t === 'c' ? 'team' : 'team-lock';
	}

	if (blocker === 'federated') {
		return 'globe';
	}

	if (t === 'd') {
		return usernames && usernames.length > 2 ? 'balloon' : 'at';
	}

	return t === 'c' ? 'hashtag' : 'hashtag-lock';
};

export const getRoomTypeLabel = ({ t, prid, teamMain }: Pick<ListedRoom, 't' | 'prid' | 'teamMain'>) => {
	if (teamMain) {
		return t === 'c' ? 'Teams_Public_Team' : 'Teams_Private_Team';
	}

	if (prid) {
		return 'Discussion';
	}

	if (t === 'd') {
		return 'Direct_Message';
	}

	return t === 'c' ? 'Channel' : 'Private_Channel';
};

export const ENCRYPTION_BLOCKER_LABELS = {
	'public-room': 'Encryption_blocker_public_room',
	'no-member-with-key': 'Encryption_blocker_no_member_with_key',
	'federated': 'Encryption_blocker_federated',
} as const satisfies Record<EncryptionBlocker, string>;
