import { cronJobs } from '@rocket.chat/cron';

import { dispatchDueMessageReminders } from '../lib/messageReminders/deliverMessageReminder';

const JOB_NAME = 'messageRemindersDispatch';

export async function messageRemindersCron(): Promise<void> {
	// A process that dies mid-run leaves the job locked for ten minutes; a fresh job has no lock.
	if (await cronJobs.has(JOB_NAME)) {
		await cronJobs.remove(JOB_NAME);
	}
	await cronJobs.add(JOB_NAME, '* * * * *', async () => dispatchDueMessageReminders());

	setTimeout(() => void dispatchDueMessageReminders(), 7000);
}
