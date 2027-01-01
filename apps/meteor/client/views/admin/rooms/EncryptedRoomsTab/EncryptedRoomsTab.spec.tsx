import { mockAppRoot } from '@rocket.chat/mock-providers';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import EncryptedRoomsTab from './EncryptedRoomsTab';
import type { EncryptedRoom, HistoryEncryptionRun } from './encryptedRoom';

const runOf = (status: HistoryEncryptionRun['status'], details: Partial<HistoryEncryptionRun> = {}): HistoryEncryptionRun => ({
	status,
	startedAt: '2026-12-30T09:00:00.000Z',
	startedBy: { _id: 'alice-id', username: 'alice' },
	total: 0,
	encrypted: 0,
	encryptedFiles: 0,
	skippedFiles: 0,
	recipients: 0,
	...details,
});

const roomOf = (name: string, details: Partial<EncryptedRoom> = {}): EncryptedRoom => ({
	_id: name,
	t: 'p',
	name,
	usersCount: 9,
	membersWithKeys: 7,
	hasPlaintextHistory: true,
	...details,
});

const untouched = roomOf('untouched', { lm: '2026-12-29T08:30:00.000Z' });
const queued = roomOf('queued', { history: runOf('queued') });
const running = roomOf('running', { history: runOf('running', { total: 4500, encrypted: 120, recipients: 7 }) });
const done = roomOf('done', {
	hasPlaintextHistory: false,
	history: runOf('done', { finishedAt: '2026-12-30T10:00:00.000Z', total: 40, encrypted: 40, encryptedFiles: 3, skippedFiles: 1 }),
});
const failed = roomOf('failed', { history: runOf('failed', { error: '3 message(s) could not be encrypted' }) });
const interrupted = roomOf('interrupted', { history: runOf('interrupted', { total: 10, encrypted: 4 }) });
const keyless = roomOf('keyless', { membersWithKeys: 0, blocker: 'no-member-with-key' });
const bornEncrypted = roomOf('born-encrypted', { hasPlaintextHistory: false });
const postedToSince = roomOf('posted-to-since', { history: done.history });
const stoppedWhileTidyingUp = roomOf('stopped-while-tidying-up', { hasPlaintextHistory: false, history: runOf('interrupted') });

const everyState = [untouched, queued, running, done, failed, interrupted, keyless, bornEncrypted, postedToSince, stoppedWhileTidyingUp];

const translations = {
	Cancel: 'Cancel',
	Enable_encryption_warning_cannot_be_turned_off: 'Nobody will be able to turn encryption off again.',
	Encrypt_history: 'Encrypt history',
	Encrypt_history_in_selected_rooms: 'Encrypt history ({{selected}})',
	Encrypt_history_warning_cannot_be_undone: 'This cannot be undone.',
	Encrypt_history_warning_files_disabled: 'File encryption is off.',
	Encrypt_history_warning_files_pending: 'Files pending {{files}}',
	History_encryption_state_files_disabled: 'Enable file encryption and try again.',
	Encryption_blocker_no_member_with_key: 'No member has encryption keys yet',
	Encryption_skipped_history_already_running: 'Skipped rooms whose history is already being encrypted: {{skippedCount}}',
	Encryption_skipped_no_member_with_key: 'Skipped rooms where no member has encryption keys: {{skippedCount}}',
	History_encryption_files_encrypted: 'Files encrypted: {{encryptedFiles}}',
	History_encryption_files_skipped: 'Files skipped: {{skippedFiles}}',
	History_encryption_started_by: 'Started by: {{username}}',
	History_encryption_started_in_rooms: 'History encryption started: {{startedCount}}',
	History_encryption_state_done: 'Done: {{finishedAt}}',
	History_encryption_state_failed: 'Error: {{error}}',
	History_encryption_state_interrupted: 'Interrupted — start it again',
	History_encryption_state_never_started: 'Never started',
	History_encryption_state_queued: 'Queued',
	History_encryption_state_running: 'Encrypting: {{encrypted}} of {{total}}',
	Members_with_keys_of_total: '{{withKeys}} of {{total}}',
	More_actions: 'More actions',
	Private_Channel: 'Private channel',
	Select_all_rooms_on_page: 'Select all rooms on this page',
	Select_room_name: 'Select {{roomName}}',
	Unencrypted_history_absent: 'None',
	Unencrypted_history_present: 'Yes',
};

type EncryptRoomsHistory = (params: { rids: string[] }) => {
	started: string[];
	skipped: { rid: string; reason: 'public-room' | 'no-member-with-key' | 'federated' | 'room-not-found' | 'already-running' }[];
};

const pageOf = (rooms: EncryptedRoom[]) => ({ rooms, count: rooms.length, offset: 0, total: rooms.length });

const setup = ({
	pages = [everyState],
	encryptFiles = true,
	encryptRoomsHistory = ({ rids }) => ({ started: rids, skipped: [] }),
}: {
	/** What the server answers each time the list is read; the last page is repeated from then on */
	pages?: EncryptedRoom[][];
	encryptFiles?: boolean;
	encryptRoomsHistory?: EncryptRoomsHistory;
} = {}) => {
	let reads = 0;
	const listRooms = jest.fn(() => pageOf(pages[Math.min(reads++, pages.length - 1)]));
	const encryptHistory = jest.fn(encryptRoomsHistory);
	const dispatchToastMessage = jest.fn();

	render(<EncryptedRoomsTab />, {
		wrapper: mockAppRoot()
			.withTranslations('en', 'core', translations)
			.withSetting('E2E_Enable_Encrypt_Files', encryptFiles)
			.withEndpoint('POST', '/v1/e2e.countHistoryFiles', () => ({ files: 1 }))
			.withEndpoint('GET', '/v1/e2e.encryptedRooms', listRooms)
			.withEndpoint('POST', '/v1/e2e.encryptRoomsHistory', encryptHistory)
			.withToastMessageDispatch(dispatchToastMessage)
			.build(),
	});

	return { listRooms, encryptHistory, dispatchToastMessage };
};

const rowOf = (roomName: string) => screen.getByRole('row', { name: (rowName) => rowName.includes(`Select ${roomName}`) });

const selectionCheckbox = (roomName: string) => screen.getByRole('checkbox', { name: `Select ${roomName}` });

const rowActions = (roomName: string) => within(rowOf(roomName)).queryByRole('button', { name: 'More actions' });

const confirmInDialog = async () => {
	const dialog = await screen.findByRole('dialog');
	await userEvent.click(within(dialog).getByRole('button', { name: 'Encrypt history' }));
};

describe('EncryptedRoomsTab', () => {
	it('tells how far the server got with the history of each room', async () => {
		setup();

		await waitFor(() => rowOf('untouched'));

		expect(within(rowOf('untouched')).getByText('Never started')).toBeInTheDocument();
		expect(within(rowOf('queued')).getByText('Queued')).toBeInTheDocument();
		expect(within(rowOf('running')).getByText('Encrypting: 120 of 4500')).toBeInTheDocument();
		expect(within(rowOf('done')).getByText('Done: December 30th, 2026 10:00 AM')).toBeInTheDocument();
		expect(within(rowOf('failed')).getByText('Error: 3 message(s) could not be encrypted')).toBeInTheDocument();
		expect(within(rowOf('interrupted')).getByText('Interrupted — start it again')).toBeInTheDocument();
	});

	it('tells what a run did to the files and who started it', async () => {
		setup();

		const row = within(await waitFor(() => rowOf('done')));

		expect(row.getByText('Files encrypted: 3')).toBeInTheDocument();
		expect(row.getByText('Files skipped: 1')).toBeInTheDocument();
		expect(row.getByText('Started by: alice')).toBeInTheDocument();

		// A run that touched no file says nothing about files, and a room never run names nobody
		expect(within(rowOf('queued')).queryByText(/^Files/)).not.toBeInTheDocument();
		expect(within(rowOf('untouched')).queryByText(/^Started by/)).not.toBeInTheDocument();
	});

	it('tells which rooms still store messages in the clear, what kind of room each is, and who holds keys', async () => {
		setup();

		const row = within(await waitFor(() => rowOf('untouched')));

		expect(row.getByText('Yes')).toBeInTheDocument();
		expect(row.getByText('Private channel')).toBeInTheDocument();
		expect(row.getByText('7 of 9')).toBeInTheDocument();
		expect(row.getByText('December 29th, 2026 8:30 AM')).toBeInTheDocument();
		expect(within(rowOf('done')).getByText('None')).toBeInTheDocument();
	});

	it('keeps out of the selection the rooms whose history cannot be encrypted now, or has nothing left to encrypt', async () => {
		setup();

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select all rooms on this page' }));

		// Messages in the clear, or a run that stopped before it was through
		for (const roomName of ['untouched', 'failed', 'interrupted', 'posted-to-since', 'stopped-while-tidying-up']) {
			expect(selectionCheckbox(roomName)).toBeChecked();
			expect(rowActions(roomName)).toBeEnabled();
		}

		// Already waiting for the server or being worked on, a room where nobody could receive the key, and rooms with nothing in the clear
		for (const roomName of ['queued', 'running', 'keyless', 'done', 'born-encrypted']) {
			expect(selectionCheckbox(roomName)).toBeDisabled();
			expect(selectionCheckbox(roomName)).not.toBeChecked();
			expect(rowActions(roomName)).not.toBeInTheDocument();
		}

		// What keeps a room from being encrypted is said in place of its kind
		expect(within(rowOf('keyless')).getByText('No member has encryption keys yet')).toBeInTheDocument();
		expect(within(rowOf('keyless')).queryByText('Private channel')).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Encrypt history (5)' })).toBeEnabled();
	});

	it('shows on the bulk button how many rooms are selected', async () => {
		setup();

		expect(await screen.findByRole('button', { name: 'Encrypt history (0)' })).toBeDisabled();

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select untouched' }));
		await userEvent.click(selectionCheckbox('failed'));

		expect(screen.getByRole('button', { name: 'Encrypt history (2)' })).toBeEnabled();
	});

	it('warns when files must wait and keeps the failed room selectable', async () => {
		setup({
			encryptFiles: false,
			pages: [[roomOf('pending', { history: runOf('failed', { error: 'error-e2e-history-files-disabled', skippedFiles: 1 }) })]],
		});
		expect(await screen.findByText('Enable file encryption and try again.')).toBeInTheDocument();
		await userEvent.click(selectionCheckbox('pending'));
		await userEvent.click(screen.getByRole('button', { name: 'Encrypt history (1)' }));
		const dialog = within(await screen.findByRole('dialog'));
		expect(dialog.getByText('pending')).toBeInTheDocument();
		expect(dialog.getByText('File encryption is off.')).toBeInTheDocument();
		expect(await dialog.findByText('Files pending 1')).toBeInTheDocument();
		expect(dialog.queryByText('This cannot be undone.')).not.toBeInTheDocument();
	});

	it('has the server encrypt the history of the selected rooms once the administrator confirms', async () => {
		const { encryptHistory, listRooms, dispatchToastMessage } = setup();

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select untouched' }));
		await userEvent.click(selectionCheckbox('interrupted'));
		await userEvent.click(screen.getByRole('button', { name: 'Encrypt history (2)' }));

		const dialog = within(await screen.findByRole('dialog'));
		expect(dialog.getByText('This cannot be undone.')).toBeInTheDocument();
		expect(dialog.getByText('untouched, interrupted')).toBeInTheDocument();
		// These rooms are encrypted already, so nothing is said about turning encryption on
		expect(dialog.queryByText('Nobody will be able to turn encryption off again.')).not.toBeInTheDocument();
		expect(encryptHistory).not.toHaveBeenCalled();

		await confirmInDialog();

		await waitFor(() => expect(encryptHistory).toHaveBeenCalledWith({ rids: ['untouched', 'interrupted'] }));
		await waitFor(() => expect(dispatchToastMessage).toHaveBeenCalledWith({ type: 'success', message: 'History encryption started: 2' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

		// The list is asked again and nothing stays ticked
		await waitFor(() => expect(listRooms).toHaveBeenCalledTimes(2));
		expect(await screen.findByRole('button', { name: 'Encrypt history (0)' })).toBeDisabled();
	});

	it('encrypts the history of a single room from its row', async () => {
		const { encryptHistory } = setup();

		await userEvent.click(within(await waitFor(() => rowOf('failed'))).getByRole('button', { name: 'More actions' }));
		await userEvent.click(await screen.findByRole('menuitem', { name: 'Encrypt history' }));
		await confirmInDialog();

		await waitFor(() => expect(encryptHistory).toHaveBeenCalledWith({ rids: ['failed'] }));
	});

	it('leaves the rooms alone when the administrator cancels', async () => {
		const { encryptHistory } = setup();

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select untouched' }));
		await userEvent.click(screen.getByRole('button', { name: 'Encrypt history (1)' }));
		await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));

		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(encryptHistory).not.toHaveBeenCalled();
		expect(selectionCheckbox('untouched')).toBeChecked();
	});

	it('reports the rooms the server skipped, by reason', async () => {
		const { dispatchToastMessage } = setup({
			encryptRoomsHistory: () => ({
				started: [],
				skipped: [
					{ rid: 'untouched', reason: 'already-running' },
					{ rid: 'failed', reason: 'no-member-with-key' },
				],
			}),
		});

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select untouched' }));
		await userEvent.click(selectionCheckbox('failed'));
		await userEvent.click(screen.getByRole('button', { name: 'Encrypt history (2)' }));
		await confirmInDialog();

		await waitFor(() =>
			expect(dispatchToastMessage).toHaveBeenCalledWith({
				type: 'info',
				message: 'Skipped rooms whose history is already being encrypted: 1',
			}),
		);
		expect(dispatchToastMessage).toHaveBeenCalledWith({
			type: 'warning',
			message: 'Skipped rooms where no member has encryption keys: 1',
		});
		expect(dispatchToastMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
	});

	it('shows the server error when the history encryption cannot be started', async () => {
		const failure = new Error('error-e2e-disabled');
		const { dispatchToastMessage } = setup({
			encryptRoomsHistory: () => {
				throw failure;
			},
		});

		await userEvent.click(await screen.findByRole('checkbox', { name: 'Select untouched' }));
		await userEvent.click(screen.getByRole('button', { name: 'Encrypt history (1)' }));
		await confirmInDialog();

		await waitFor(() => expect(dispatchToastMessage).toHaveBeenCalledWith({ type: 'error', message: failure }));
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
	});

	describe('while the server works', () => {
		const PROGRESS_REFRESH_MS = 3000;

		beforeEach(() => {
			jest.useFakeTimers();
		});

		afterEach(() => {
			jest.useRealTimers();
		});

		const letTimePass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

		it.each([
			['waits in the queue', queued],
			['is being encrypted', running],
		])('reads the list again every three seconds while a room of the page %s', async (_state, room) => {
			const { listRooms } = setup({ pages: [[untouched, room]] });

			expect(await screen.findByText('Never started')).toBeInTheDocument();
			expect(listRooms).toHaveBeenCalledTimes(1);

			await letTimePass(PROGRESS_REFRESH_MS);
			expect(listRooms).toHaveBeenCalledTimes(2);

			await letTimePass(PROGRESS_REFRESH_MS);
			expect(listRooms).toHaveBeenCalledTimes(3);
		});

		it('does not read the list again by itself when no room of the page is waiting or being encrypted', async () => {
			const { listRooms } = setup({ pages: [[untouched, done, failed, interrupted, keyless]] });

			await waitFor(() => rowOf('untouched'));
			await letTimePass(10 * PROGRESS_REFRESH_MS);

			expect(listRooms).toHaveBeenCalledTimes(1);
		});

		it('follows a run to its end and then stops reading the list', async () => {
			const { listRooms } = setup({ pages: [[running], [{ ...running, hasPlaintextHistory: false, history: done.history }]] });

			expect(await screen.findByText('Encrypting: 120 of 4500')).toBeInTheDocument();

			await letTimePass(PROGRESS_REFRESH_MS);
			expect(await screen.findByText('Done: December 30th, 2026 10:00 AM')).toBeInTheDocument();
			expect(listRooms).toHaveBeenCalledTimes(2);

			await letTimePass(10 * PROGRESS_REFRESH_MS);
			expect(listRooms).toHaveBeenCalledTimes(2);
		});
	});
});
