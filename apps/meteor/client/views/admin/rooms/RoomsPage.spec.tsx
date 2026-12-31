import { mockAppRoot } from '@rocket.chat/mock-providers';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import RoomsPage from './RoomsPage';

jest.mock('./RoomsTable', () => () => <p>all rooms</p>);
jest.mock('./UnencryptedRoomsTab/UnencryptedRoomsTab', () => () => <p>rooms without encryption</p>);
jest.mock('./EncryptedRoomsTab/EncryptedRoomsTab', () => () => <p>history encryption</p>);
jest.mock('./EditRoomWithData', () => () => <p>room editor</p>);

const FORCE_ENCRYPTION = 'force-room-e2e-encryption';

const setup = ({ context, canForceEncryption }: { context?: string; canForceEncryption: boolean }) => {
	const navigate = jest.fn();
	const root = mockAppRoot()
		.withTranslations('en', 'core', {
			All_rooms: 'All rooms',
			Rooms_history_encryption: 'History encryption',
			Rooms_without_encryption: 'Without encryption',
		})
		.withRouter({ navigate });

	if (context) {
		root.withRouteParameter('context', context);
	}

	if (canForceEncryption) {
		root.withPermission(FORCE_ENCRYPTION);
	}

	render(<RoomsPage />, { wrapper: root.build() });

	return { navigate };
};

describe('RoomsPage', () => {
	it('lists every room, without tabs, for an administrator who cannot force encryption', () => {
		setup({ canForceEncryption: false });

		expect(screen.getByText('all rooms')).toBeInTheDocument();
		expect(screen.queryByRole('tab')).not.toBeInTheDocument();
	});

	it.each(['unencrypted', 'encrypted'])('does not open the %s rooms through the address alone', (context) => {
		setup({ context, canForceEncryption: false });

		expect(screen.getByText('all rooms')).toBeInTheDocument();
		expect(screen.queryByText('rooms without encryption')).not.toBeInTheDocument();
		expect(screen.queryByText('history encryption')).not.toBeInTheDocument();
		expect(screen.queryByText('room editor')).not.toBeInTheDocument();
	});

	it('offers the rooms without encryption as a second tab', async () => {
		const { navigate } = setup({ canForceEncryption: true });

		expect(screen.getByRole('tab', { name: 'All rooms' })).toHaveAttribute('aria-selected', 'true');
		expect(screen.getByText('all rooms')).toBeInTheDocument();

		await userEvent.click(screen.getByRole('tab', { name: 'Without encryption' }));

		expect(navigate).toHaveBeenCalledWith({ name: 'admin-rooms', params: { context: 'unencrypted' } });
	});

	it('shows the rooms without encryption in their tab, with no room editor', async () => {
		const { navigate } = setup({ context: 'unencrypted', canForceEncryption: true });

		expect(screen.getByRole('tab', { name: 'Without encryption' })).toHaveAttribute('aria-selected', 'true');
		expect(screen.getByText('rooms without encryption')).toBeInTheDocument();
		expect(screen.queryByText('all rooms')).not.toBeInTheDocument();
		expect(screen.queryByText('room editor')).not.toBeInTheDocument();

		await userEvent.click(screen.getByRole('tab', { name: 'All rooms' }));

		expect(navigate).toHaveBeenCalledWith({ name: 'admin-rooms', params: {} });
	});

	it('offers the history encryption as a third tab', async () => {
		const { navigate } = setup({ canForceEncryption: true });

		await userEvent.click(screen.getByRole('tab', { name: 'History encryption' }));

		expect(navigate).toHaveBeenCalledWith({ name: 'admin-rooms', params: { context: 'encrypted' } });
	});

	it('shows the history encryption in its tab, with no room editor', () => {
		setup({ context: 'encrypted', canForceEncryption: true });

		expect(screen.getByRole('tab', { name: 'History encryption' })).toHaveAttribute('aria-selected', 'true');
		expect(screen.getByText('history encryption')).toBeInTheDocument();
		expect(screen.queryByText('all rooms')).not.toBeInTheDocument();
		expect(screen.queryByText('rooms without encryption')).not.toBeInTheDocument();
		expect(screen.queryByText('room editor')).not.toBeInTheDocument();
	});

	it('still opens the room editor over the list of every room', () => {
		setup({ context: 'edit', canForceEncryption: true });

		expect(screen.getByRole('tab', { name: 'All rooms' })).toHaveAttribute('aria-selected', 'true');
		expect(screen.getByText('all rooms')).toBeInTheDocument();
		expect(screen.getByText('room editor')).toBeInTheDocument();
	});
});
