import { useRouter } from '@rocket.chat/ui-contexts';
import { useTranslation } from 'react-i18next';

import { PageTabs } from '../../../components/PageTabs';

export type RoomsTab = 'all' | 'unencrypted' | 'encrypted';

/** The tabs of the room encryption administration; each is a route context of its own name. */
export type RoomsEncryptionTab = Exclude<RoomsTab, 'all'>;

export const isRoomsEncryptionTab = (context: string | undefined): context is RoomsEncryptionTab =>
	context === 'unencrypted' || context === 'encrypted';

export type RoomsTabsProps = {
	selected: RoomsTab;
};

const RoomsTabs = ({ selected }: RoomsTabsProps) => {
	const { t } = useTranslation();
	const router = useRouter();

	return (
		<PageTabs<RoomsTab>
			items={[
				{ id: 'all', label: t('All_rooms') },
				{ id: 'unencrypted', label: t('Rooms_without_encryption') },
				{ id: 'encrypted', label: t('Rooms_history_encryption') },
			]}
			selected={selected}
			onSelect={(tab) => router.navigate({ name: 'admin-rooms', params: tab === 'all' ? {} : { context: tab } })}
		/>
	);
};

export default RoomsTabs;
