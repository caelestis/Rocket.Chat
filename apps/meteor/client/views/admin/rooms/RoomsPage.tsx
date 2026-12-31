import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { ContextualbarDialog, Page, PageHeader, PageContent } from '@rocket.chat/ui-client';
import { usePermission, useRouteParameter, useRouter } from '@rocket.chat/ui-contexts';
import { useTranslation } from 'react-i18next';

import EditRoomWithData from './EditRoomWithData';
import RoomsTable from './RoomsTable';
import RoomsTabs from './RoomsTabs';
import UnencryptedRoomsTab from './UnencryptedRoomsTab/UnencryptedRoomsTab';

const RoomsPage = () => {
	const { t } = useTranslation();
	const router = useRouter();
	const id = useRouteParameter('id');
	const context = useRouteParameter('context');
	const canForceEncryption = usePermission('force-room-e2e-encryption');
	const isUnencryptedTab = context === 'unencrypted';

	const handleCloseContextualbar = useStableCallback(() => router.navigate('/admin/rooms'));

	return (
		<Page flexDirection='row'>
			<Page>
				<PageHeader title={t('Rooms')} />
				{canForceEncryption && <RoomsTabs selected={isUnencryptedTab ? 'unencrypted' : 'all'} />}
				<PageContent>{isUnencryptedTab && canForceEncryption ? <UnencryptedRoomsTab /> : <RoomsTable />}</PageContent>
			</Page>
			{context && !isUnencryptedTab && (
				<ContextualbarDialog onClose={handleCloseContextualbar}>
					<EditRoomWithData rid={id} onClose={handleCloseContextualbar} />
				</ContextualbarDialog>
			)}
		</Page>
	);
};

export default RoomsPage;
