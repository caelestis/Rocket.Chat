import { useFormatDateAndTime } from '@rocket.chat/ui-client';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import type { HistoryEncryptionRun } from './encryptedRoom';
import StateWithDetails from './layout/StateWithDetails';
import type { StateWithDetailsProps } from './layout/StateWithDetails';

const STATUS_TONES = {
	queued: 'neutral',
	running: 'neutral',
	done: 'success',
	failed: 'danger',
	interrupted: 'warning',
} as const satisfies Record<HistoryEncryptionRun['status'], StateWithDetailsProps['tone']>;

const describeStatus = (run: HistoryEncryptionRun, t: TFunction, formatDateAndTime: (date: string) => string): string => {
	switch (run.status) {
		case 'queued':
			return t('History_encryption_state_queued');
		case 'running':
			return t('History_encryption_state_running', { encrypted: run.encrypted, total: run.total });
		case 'done':
			return run.finishedAt ? t('History_encryption_state_done', { finishedAt: formatDateAndTime(run.finishedAt) }) : t('Done');
		case 'failed':
			if (run.error === 'error-e2e-history-files-disabled') {
				return t('History_encryption_state_files_disabled');
			}
			return run.error ? t('History_encryption_state_failed', { error: run.error }) : t('Error');
		case 'interrupted':
			return t('History_encryption_state_interrupted');
	}
};

export type HistoryEncryptionStateProps = {
	/** `undefined` when the history of the room was never encrypted */
	run: HistoryEncryptionRun | undefined;
	needsPreviewRefresh?: boolean;
};

/**
 * How far the server got with encrypting the history of a room: the state of the last run, what it did to the files, and who started it.
 */
const HistoryEncryptionState = ({ run, needsPreviewRefresh }: HistoryEncryptionStateProps) => {
	const { t } = useTranslation();
	const formatDateAndTime = useFormatDateAndTime();

	if (needsPreviewRefresh && (!run || run.status === 'done')) {
		return <StateWithDetails tone='warning' state={t('History_encryption_state_preview_refresh')} />;
	}

	if (!run) {
		return <StateWithDetails tone='muted' state={t('History_encryption_state_never_started')} />;
	}

	const details = [
		run.encryptedFiles > 0 && t('History_encryption_files_encrypted', { encryptedFiles: run.encryptedFiles }),
		run.skippedFiles > 0 && t('History_encryption_files_skipped', { skippedFiles: run.skippedFiles }),
		run.recipients > 0 && t('History_encryption_recipients', { recipients: run.recipients }),
		run.startedBy.username && t('History_encryption_started_by', { username: run.startedBy.username }),
	].filter((detail): detail is string => Boolean(detail));

	return <StateWithDetails tone={STATUS_TONES[run.status]} state={describeStatus(run, t, formatDateAndTime)} details={details} />;
};

export default HistoryEncryptionState;
