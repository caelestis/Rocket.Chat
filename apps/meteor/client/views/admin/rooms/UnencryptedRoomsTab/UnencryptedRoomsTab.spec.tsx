import { mockAppRoot } from '@rocket.chat/mock-providers';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import UnencryptedRoomsTab from './UnencryptedRoomsTab';
import type { UnencryptedRoom } from './unencryptedRoom';

const finance: UnencryptedRoom = {
	_id: 'finance',
	t: 'p',
	name: 'finance',
	fname: 'Finance',
	usersCount: 9,
	membersWithKeys: 7,
	lm: '2026-12-30T10:00:00.000Z',
	disabled: { at: '2026-12-29T08:30:00.000Z', by: { _id: 'alice-id', username: 'alice' } },
};

const directMessage: UnencryptedRoom = { _id: 'alice-bob', t: 'd', usernames: ['alice', 'bob'], usersCount: 2, membersWithKeys: 2 };

const publicChannel: UnencryptedRoom = {
	_id: 'general',
	t: 'c',
	name: 'general',
	usersCount: 40,
	membersWithKeys: 12,
	blocker: 'public-room',
};

const keylessGroup: UnencryptedRoom = {
	_id: 'archive',
	t: 'p',
	name: 'archive',
	usersCount: 3,
	membersWithKeys: 0,
	blocker: 'no-member-with-key',
};

const rooms = [finance, directMessage, publicChannel, keylessGroup];

const translations = {
	Cancel: 'Cancel',
	Enable_encryption: 'Enable encryption',
	Enable_encryption_and_encrypt_history: 'Enable and encrypt history',
	Enable_encryption_and_encrypt_history_in_selected_rooms: 'Enable and encrypt history ({{selected}})',
	Enable_encryption_in_selected_rooms: 'Enable encryption ({{selected}})',
	Enable_encryption_warning_cannot_be_turned_off: 'Nobody will be able to turn encryption off again.',
	Enable_encryption_warning_integrations: 'Bots that post as users will no longer be able to post.',
	Encrypt_history_warning_cannot_be_undone: 'This cannot be undone.',
	Encryption_skipped_history_already_running: 'Skipped rooms whose history is already being encrypted: {{skippedCount}}',
	History_encryption_started_in_rooms: 'History encryption started: {{startedCount}}',
	Encryption_blocker_no_member_with_key: 'No member has encryption keys yet',
	Encryption_blocker_public_room: 'Public channel: make it private first',
	Encryption_enabled_in_rooms: 'Encryption enabled: {{enabledCount}}',
	Encryption_skipped_no_member_with_key: 'Skipped rooms where no member has encryption keys: {{skippedCount}}',
	Encryption_skipped_already_encrypted: 'Already encrypted: {{skippedCount}}',
	Members_with_keys_of_total: '{{withKeys}} of {{total}}',
	More_actions: 'More actions',
	Private_Channel: 'Private channel',
	Select_all_rooms_on_page: 'Select all rooms on this page',
	Select_room_name: 'Select {{roomName}}',
};

type EnableRoomsEncryption = (params: { rids: string[] }) => {
	enabled: string[];
	skipped: { rid: string; reason: 'public-room' | 'no-member-with-key' | 'federated' | 'room-not-found' | 'already-encrypted' }[];
};

type EncryptRoomsHistory = (params: { rids: string[] }) => {
	started: string[];
	skipped: { rid: string; reason: 'public-room' | 'no-member-with-key' | 'federated' | 'room-not-found' | 'already-running' }[];
};

const setup = (
	enableRoomsEncryption: EnableRoomsEncryption = ({ rids }) => ({ enabled: rids, skipped: [] }),
	encryptRoomsHistory: EncryptRoomsHistory = ({ rids }) => ({ started: rids, skipped: [] }),
) => {
	const listRooms = jest.fn(() => ({ rooms, count: rooms.length, offset: 0, total: rooms.length }));
	const enable = jest.fn(enableRoomsEncryption);
	const encryptHistory = jest.fn(encryptRoomsHistory);
	const dispatchToastMessage = jest.fn();

	render(<UnencryptedRoomsTab />, {
		wrapper: mockAppRoot()
			.withTranslations('en', 'core', translations)
			.withEndpoint('GET', '/v1/e2e.unencryptedRooms', listRooms)
			.withEndpoint('POST', '/v1/e2e.enableRoomsEncryption', enable)
			.withEndpoint('POST', '/v1/e2e.encryptRoomsHistory', encryptHistory)
			.withToastMessageDispatch(dispatchToastMessage)
			.build(),
	});

	return { listRooms, enable, encryptHistory, dispatchToastMessage };
};

const rowOf = (roomName: string) => screen.getByRole('row', { name: (rowName) => rowName.includes(`Select ${roomName}`) });

const selectionCheckbox = (roomName: string) => screen.getByRole('checkbox', { name: `Select ${roomName}` });

const chooseRowAction = async (roomName: string, action: string) => {
	await userEvent.click(within(await waitFor(() => rowOf(roomName))).getByRole('button', { name: 'More actions' }));
	await userEvent.click(await screen.findByRole('menuitem', { name: action }));
};

const confirmInDialog = async (confirmText = 'Enable encryption') => {
	const dialog = await screen.findByRole('dialog');
	await userEvent.click(within(dialog).getByRole('button', { name: confirmText }));
};

describe('UnencryptedRoomsTab', () => {
	it('shows what kind of room it is, who holds keys, and who turned encryption off and when', async () => {
		setup();

		const row = within(await waitFor(() => rowOf('Finance')));

		expect(row.getByText('Private channel')).toBeInTheDocument();
		expect(row.getByText('7 of 9')).toBeInTheDocument();
		expect(row.getByText('alice')).toBeInTheDocument();
		expect(row.getByText('December 29th, 2026 8:30 AM')).toBeInTheDocument();
		expect(row.getByText('December 30th, 2026 10:00 AM')).toBeInTheDocument();
	});

	it('keeps the rooms that cannot be encrypted out of the selection', async () => {
		setup();

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select all rooms on this page' }));

		expect(selectionCheckbox('Finance')).toBeChecked();
		expect(selectionCheckbox('alice x bob')).toBeChecked();

		// A public channel and a room where nobody could receive the room key
		for (const roomName of ['general', 'archive']) {
			expect(selectionCheckbox(roomName)).toBeDisabled();
			expect(selectionCheckbox(roomName)).not.toBeChecked();
			expect(within(rowOf(roomName)).queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
		}

		// What keeps a room from being encrypted is said in place of its kind
		expect(within(rowOf('general')).getByText('Public channel: make it private first')).toBeInTheDocument();
		expect(within(rowOf('archive')).getByText('No member has encryption keys yet')).toBeInTheDocument();
		expect(within(rowOf('archive')).queryByText('Private channel')).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Enable encryption (2)' })).toBeEnabled();
	});

	it('shows on the bulk button how many rooms are selected', async () => {
		setup();

		expect(await screen.findByRole('button', { name: 'Enable encryption (0)' })).toBeDisabled();

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select Finance' }));
		expect(screen.getByRole('button', { name: 'Enable encryption (1)' })).toBeEnabled();

		await userEvent.click(selectionCheckbox('alice x bob'));
		expect(screen.getByRole('button', { name: 'Enable encryption (2)' })).toBeEnabled();
		expect(screen.getByRole('checkbox', { name: 'Select all rooms on this page' })).toBeChecked();

		await userEvent.click(selectionCheckbox('Finance'));
		expect(screen.getByRole('button', { name: 'Enable encryption (1)' })).toBeEnabled();
		expect(screen.getByRole('checkbox', { name: 'Select all rooms on this page' })).not.toBeChecked();
	});

	it('encrypts the selected rooms once the administrator confirms', async () => {
		const { enable, listRooms, dispatchToastMessage } = setup();

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select all rooms on this page' }));
		await userEvent.click(screen.getByRole('button', { name: 'Enable encryption (2)' }));

		expect(await screen.findByRole('dialog')).toBeInTheDocument();
		expect(enable).not.toHaveBeenCalled();

		await confirmInDialog();

		await waitFor(() => expect(enable).toHaveBeenCalledWith({ rids: ['finance', 'alice-bob'] }));
		await waitFor(() => expect(dispatchToastMessage).toHaveBeenCalledWith({ type: 'success', message: 'Encryption enabled: 2' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

		// The list is asked again and nothing stays ticked
		await waitFor(() => expect(listRooms).toHaveBeenCalledTimes(2));
		expect(await screen.findByRole('button', { name: 'Enable encryption (0)' })).toBeDisabled();
	});

	it('encrypts a single room from its row', async () => {
		const { enable } = setup();

		await chooseRowAction('alice x bob', 'Enable encryption');
		await confirmInDialog();

		await waitFor(() => expect(enable).toHaveBeenCalledWith({ rids: ['alice-bob'] }));
	});

	it('leaves the rooms alone when the administrator cancels', async () => {
		const { enable } = setup();

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select Finance' }));
		await userEvent.click(screen.getByRole('button', { name: 'Enable encryption (1)' }));
		await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));

		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(enable).not.toHaveBeenCalled();
		expect(selectionCheckbox('Finance')).toBeChecked();
	});

	it('reports the rooms the server skipped, by reason', async () => {
		const { dispatchToastMessage } = setup(() => ({
			enabled: [],
			skipped: [
				{ rid: 'finance', reason: 'no-member-with-key' },
				{ rid: 'alice-bob', reason: 'already-encrypted' },
			],
		}));

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select all rooms on this page' }));
		await userEvent.click(screen.getByRole('button', { name: 'Enable encryption (2)' }));
		await confirmInDialog();

		await waitFor(() =>
			expect(dispatchToastMessage).toHaveBeenCalledWith({
				type: 'warning',
				message: 'Skipped rooms where no member has encryption keys: 1',
			}),
		);
		expect(dispatchToastMessage).toHaveBeenCalledWith({ type: 'info', message: 'Already encrypted: 1' });
		expect(dispatchToastMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
	});

	it('turns encryption on and has the server encrypt the history of the selected rooms once the administrator confirms', async () => {
		const { enable, encryptHistory, listRooms, dispatchToastMessage } = setup();

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select all rooms on this page' }));
		await userEvent.click(screen.getByRole('button', { name: 'Enable and encrypt history (2)' }));

		// Both what encrypting the history does and what turning encryption on brings
		const dialog = within(await screen.findByRole('dialog'));
		expect(dialog.getByText('This cannot be undone.')).toBeInTheDocument();
		expect(dialog.getByText('Nobody will be able to turn encryption off again.')).toBeInTheDocument();
		expect(dialog.getByText('Bots that post as users will no longer be able to post.')).toBeInTheDocument();
		expect(encryptHistory).not.toHaveBeenCalled();

		await confirmInDialog('Enable and encrypt history');

		await waitFor(() => expect(encryptHistory).toHaveBeenCalledWith({ rids: ['finance', 'alice-bob'] }));
		await waitFor(() => expect(dispatchToastMessage).toHaveBeenCalledWith({ type: 'success', message: 'History encryption started: 2' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

		// One request does both, the list is asked again and nothing stays ticked
		expect(enable).not.toHaveBeenCalled();
		await waitFor(() => expect(listRooms).toHaveBeenCalledTimes(2));
		expect(await screen.findByRole('button', { name: 'Enable and encrypt history (0)' })).toBeDisabled();
	});

	it('turns encryption on and encrypts the history of a single room from its row', async () => {
		const { enable, encryptHistory } = setup();

		await chooseRowAction('Finance', 'Enable and encrypt history');
		await confirmInDialog('Enable and encrypt history');

		await waitFor(() => expect(encryptHistory).toHaveBeenCalledWith({ rids: ['finance'] }));
		expect(enable).not.toHaveBeenCalled();
	});

	it('reports the rooms whose history the server was already encrypting', async () => {
		const { dispatchToastMessage } = setup(undefined, ({ rids }) => ({
			started: [],
			skipped: rids.map((rid) => ({ rid, reason: 'already-running' as const })),
		}));

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select all rooms on this page' }));
		await userEvent.click(screen.getByRole('button', { name: 'Enable and encrypt history (2)' }));
		await confirmInDialog('Enable and encrypt history');

		await waitFor(() =>
			expect(dispatchToastMessage).toHaveBeenCalledWith({
				type: 'info',
				message: 'Skipped rooms whose history is already being encrypted: 2',
			}),
		);
		expect(dispatchToastMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
	});

	it('shows the server error when encryption cannot be turned on', async () => {
		const failure = new Error('error-e2e-disabled');
		const { dispatchToastMessage } = setup(() => {
			throw failure;
		});

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select Finance' }));
		await userEvent.click(screen.getByRole('button', { name: 'Enable encryption (1)' }));
		await confirmInDialog();

		await waitFor(() => expect(dispatchToastMessage).toHaveBeenCalledWith({ type: 'error', message: failure }));
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
	});
});
