import { cronJobs } from '@rocket.chat/cron';

import { dispatchDueScheduledMessages } from '../lib/scheduledMessages/dispatchScheduledMessages';

const JOB_NAME = 'scheduledMessagesDispatch';

export async function scheduledMessagesCron(): Promise<void> {
	// A process that dies mid-run leaves the job locked for ten minutes; a fresh job has no lock.
	if (await cronJobs.has(JOB_NAME)) {
		await cronJobs.remove(JOB_NAME);
	}
	await cronJobs.add(JOB_NAME, '* * * * *', async () => dispatchDueScheduledMessages());

	setTimeout(() => void dispatchDueScheduledMessages(), 5000);
}
