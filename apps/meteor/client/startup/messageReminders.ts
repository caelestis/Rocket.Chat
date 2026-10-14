import { e2e } from '../lib/e2ee/rocketchat.e2e';
import { withReminderQuote } from '../lib/messageReminders/withReminderQuote';
import { onClientMessageReceived } from '../lib/onClientMessageReceived';

onClientMessageReceived.use((message) => withReminderQuote(message, (reminder) => e2e.parseQuoteAttachment(reminder)));
