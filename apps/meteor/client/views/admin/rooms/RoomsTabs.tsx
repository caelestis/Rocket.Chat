import { useRouter } from '@rocket.chat/ui-contexts';
import { useTranslation } from 'react-i18next';

import { PageTabs } from '../../../components/PageTabs';

export type RoomsTab = 'all' | 'unencrypted';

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
			]}
			selected={selected}
			onSelect={(tab) => router.navigate({ name: 'admin-rooms', params: tab === 'unencrypted' ? { context: 'unencrypted' } : {} })}
		/>
	);
};

export default RoomsTabs;
