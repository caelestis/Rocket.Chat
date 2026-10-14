import type { TranslationKey } from '@rocket.chat/ui-contexts';

export type ReminderPreset = {
	id: string;
	label: TranslationKey;
	/** Computes the moment from "now", in the viewer's local time. */
	at: (now: Date) => Date;
};

const atHour = (date: Date, hour: number): Date => {
	const result = new Date(date);
	result.setHours(hour, 0, 0, 0);
	return result;
};

const inMinutes = (now: Date, minutes: number): Date => new Date(now.getTime() + minutes * 60 * 1000);

const tomorrowMorning = (now: Date): Date => {
	const tomorrow = new Date(now);
	tomorrow.setDate(tomorrow.getDate() + 1);
	return atHour(tomorrow, 9);
};

const nextMondayMorning = (now: Date): Date => {
	const monday = new Date(now);
	const daysAhead = (8 - monday.getDay()) % 7 || 7;
	monday.setDate(monday.getDate() + daysAhead);
	return atHour(monday, 9);
};

/** The same quick choices Slack offers, in the same order. */
export const reminderPresets: ReminderPreset[] = [
	{ id: '20m', label: 'Remind_in_20_minutes', at: (now) => inMinutes(now, 20) },
	{ id: '1h', label: 'Remind_in_1_hour', at: (now) => inMinutes(now, 60) },
	{ id: '3h', label: 'Remind_in_3_hours', at: (now) => inMinutes(now, 180) },
	{ id: 'tomorrow', label: 'Remind_tomorrow', at: tomorrowMorning },
	{ id: 'next-week', label: 'Remind_next_week', at: nextMondayMorning },
];
