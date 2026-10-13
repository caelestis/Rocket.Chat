import {
	Button,
	ButtonGroup,
	Field,
	FieldHint,
	FieldLabel,
	FieldRow,
	InputBox,
	Modal,
	ModalClose,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalTitle,
} from '@rocket.chat/fuselage';
import { useSetting } from '@rocket.chat/ui-contexts';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

type ScheduleMessageModalProps = {
	initialValue?: Date;
	title?: string;
	confirmLabel?: string;
	onConfirm: (when: Date) => Promise<void> | void;
	onClose: () => void;
};

const pad = (value: number) => String(value).padStart(2, '0');

/** `datetime-local` wants local wall-clock time without a zone. */
const toInputValue = (date: Date): string =>
	`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

const defaultWhen = () => {
	const date = new Date(Date.now() + 60 * 60 * 1000);
	date.setSeconds(0, 0);
	return date;
};

const ScheduleMessageModal = ({ initialValue, title, confirmLabel, onConfirm, onClose }: ScheduleMessageModalProps) => {
	const { t } = useTranslation();
	const fieldId = useId();
	const maxDays = useSetting('ScheduledMessages_MaxDays', 30);
	const [value, setValue] = useState(() => toInputValue(initialValue ?? defaultWhen()));
	const [busy, setBusy] = useState(false);

	const when = new Date(value);
	const tooSoon = Number.isNaN(when.getTime()) || when.getTime() < Date.now() + 60 * 1000;
	const tooFar = !tooSoon && when.getTime() > Date.now() + maxDays * 24 * 60 * 60 * 1000;

	return (
		<Modal
			is='form'
			onSubmit={async (event: React.FormEvent) => {
				event.preventDefault();
				if (tooSoon || tooFar) {
					return;
				}
				setBusy(true);
				try {
					await onConfirm(when);
				} finally {
					setBusy(false);
				}
			}}
		>
			<ModalHeader>
				<ModalTitle>{title ?? t('Send_later')}</ModalTitle>
				<ModalClose onClick={onClose} title={t('Close')} />
			</ModalHeader>
			<ModalContent>
				<Field>
					<FieldLabel htmlFor={fieldId}>{t('Scheduled_message_when')}</FieldLabel>
					<FieldRow>
						<InputBox
							id={fieldId}
							type='datetime-local'
							value={value}
							min={toInputValue(new Date())}
							onChange={(event: React.ChangeEvent<HTMLInputElement>) => setValue(event.currentTarget.value)}
						/>
					</FieldRow>
					<FieldHint>
						{tooSoon && t('Scheduled_message_too_soon')}
						{tooFar && t('Scheduled_message_too_far', { days: maxDays })}
						{!tooSoon && !tooFar && t('Scheduled_message_hint')}
					</FieldHint>
				</Field>
			</ModalContent>
			<ModalFooter>
				<ButtonGroup>
					<Button onClick={onClose}>{t('Cancel')}</Button>
					<Button type='submit' primary disabled={tooSoon || tooFar} loading={busy}>
						{confirmLabel ?? t('Schedule')}
					</Button>
				</ButtonGroup>
			</ModalFooter>
		</Modal>
	);
};

export default ScheduleMessageModal;
