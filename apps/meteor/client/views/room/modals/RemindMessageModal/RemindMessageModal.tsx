import {
	Box,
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

import { useFormatDateAndTime } from '../../../../hooks/useFormatDateAndTime';
import { reminderPresets } from '../../../../lib/messageReminders/reminderPresets';

type RemindMessageModalProps = {
	initialValue?: Date;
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

/** Quick choices first, as in Slack; the exact date is for everything else. */
const RemindMessageModal = ({ initialValue, onConfirm, onClose }: RemindMessageModalProps) => {
	const { t } = useTranslation();
	const fieldId = useId();
	const formatDateAndTime = useFormatDateAndTime();
	const maxDays = useSetting('MessageReminders_MaxDays', 365);
	const [value, setValue] = useState(() => toInputValue(initialValue ?? defaultWhen()));
	const [busy, setBusy] = useState(false);

	const when = new Date(value);
	const tooSoon = Number.isNaN(when.getTime()) || when.getTime() < Date.now() + 60 * 1000;
	const tooFar = !tooSoon && when.getTime() > Date.now() + maxDays * 24 * 60 * 60 * 1000;

	const confirm = async (date: Date) => {
		setBusy(true);
		try {
			await onConfirm(date);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Modal
			is='form'
			onSubmit={async (event: React.FormEvent) => {
				event.preventDefault();
				if (tooSoon || tooFar) {
					return;
				}
				await confirm(when);
			}}
		>
			<ModalHeader>
				<ModalTitle>{t('Remind_me_about_this')}</ModalTitle>
				<ModalClose onClick={onClose} title={t('Close')} />
			</ModalHeader>
			<ModalContent>
				<Box display='flex' flexDirection='column' marginBlockEnd={16}>
					{reminderPresets.map((preset) => {
						const at = preset.at(new Date());
						return (
							<Button key={preset.id} marginBlockEnd={8} disabled={busy} onClick={() => confirm(at)}>
								<Box display='flex' justifyContent='space-between' width='100%'>
									<span>{t(preset.label)}</span>
									<Box color='hint'>{formatDateAndTime(at)}</Box>
								</Box>
							</Button>
						);
					})}
				</Box>
				<Field>
					<FieldLabel htmlFor={fieldId}>{t('Remind_at_custom_time')}</FieldLabel>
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
						{!tooSoon && !tooFar && t('Message_reminder_hint')}
					</FieldHint>
				</Field>
			</ModalContent>
			<ModalFooter>
				<ButtonGroup>
					<Button onClick={onClose}>{t('Cancel')}</Button>
					<Button type='submit' primary disabled={tooSoon || tooFar} loading={busy}>
						{t('Set_reminder')}
					</Button>
				</ButtonGroup>
			</ModalFooter>
		</Modal>
	);
};

export default RemindMessageModal;
