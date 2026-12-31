import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { ContextualbarDialog, Page, PageHeader, PageContent } from '@rocket.chat/ui-client';
import { usePermission, useRouteParameter, useRouter } from '@rocket.chat/ui-contexts';
import { useTranslation } from 'react-i18next';

import EditRoomWithData from './EditRoomWithData';
import EncryptedRoomsTab from './EncryptedRoomsTab/EncryptedRoomsTab';
import RoomsTable from './RoomsTable';
import RoomsTabs, { isRoomsEncryptionTab } from './RoomsTabs';
import UnencryptedRoomsTab from './UnencryptedRoomsTab/UnencryptedRoomsTab';

const RoomsPage = () => {
	const { t } = useTranslation();
	const router = useRouter();
	const id = useRouteParameter('id');
	const context = useRouteParameter('context');
	const canForceEncryption = usePermission('force-room-e2e-encryption');
	const encryptionTab = isRoomsEncryptionTab(context) ? context : undefined;
	const shownEncryptionTab = canForceEncryption ? encryptionTab : undefined;

	const handleCloseContextualbar = useStableCallback(() => router.navigate('/admin/rooms'));

	return (
		<Page flexDirection='row'>
			<Page>
				<PageHeader title={t('Rooms')} />
				{canForceEncryption && <RoomsTabs selected={encryptionTab ?? 'all'} />}
				<PageContent>
					{shownEncryptionTab === 'unencrypted' && <UnencryptedRoomsTab />}
					{shownEncryptionTab === 'encrypted' && <EncryptedRoomsTab />}
					{!shownEncryptionTab && <RoomsTable />}
				</PageContent>
			</Page>
			{context && !encryptionTab && (
				<ContextualbarDialog onClose={handleCloseContextualbar}>
					<EditRoomWithData rid={id} onClose={handleCloseContextualbar} />
				</ContextualbarDialog>
			)}
		</Page>
	);
};

export default RoomsPage;
