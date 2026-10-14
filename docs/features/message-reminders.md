# Message reminders

Slack's "Remind me about this": pick a message, choose when, and get a nudge about it
later. Works in end-to-end encrypted rooms because the server never needs the text.

## Model

The server stores a reference, `uid`, `rid`, `mid`, `remindAt`, a status, the user's
`doneAt`/`doneBy`/`hiddenAt` marks, plus the reminder note already encrypted by the
client, in `rocketchat_message_reminder`. One
pending reminder per user and message; setting it again moves it.

1. **Setting.** The bell in a message's quick toolbar (next to Forward, also in threads
   and on mobile) opens a dialog with Slack's
   quick choices (20 minutes, 1 hour, 3 hours, tomorrow 9:00, next Monday 9:00) and a
   free date-time. Presets are computed in the viewer's local time. Before saving, the
   client opens (or finds) the user's DM with `rocket.cat`, obtains that room's E2EE key
   the way the composer would, and encrypts the note, a short heading plus the permalink
   of the reminded message, with it. Only the ciphertext and the DM id go to the server.
2. **Delivering.** A cron job runs every minute and claims due reminders one at a time
   with an atomic status flip. Each is replayed into that DM as a `t: 'e2e'` message from
   `rocket.cat`, carrying the stored ciphertext untouched. The ordinary notification
   pipeline then raises desktop and push alerts for the DM, with the same "encrypted
   message" placeholders every E2EE room gets. The bot has no keys of its own, so the
   low-level sender is used. When the DM is not encrypted, or the client could not get
   its key, the server falls back to a plaintext note that is only the link.
3. **Reading.** The reader's client decrypts the note with the DM key and, as for any
   encrypted message, rebuilds the quote from the permalink by fetching and decrypting
   the original with the source room's key. The bot cannot read the source room, so the
   server never attaches a quote; for the plaintext fallback a `bot.i = 'message-reminder'`
   marker makes the client build the quote the same way.
4. **Managing.** The `/reminders` page (bell in the navigation bar and the sidebar rail)
   shows the viewer's reminders across all rooms as two columns side by side, each
   scrolling on its own and loading twenty at a time as the user nears its bottom (a
   "Load more" button is there as well). "In progress" holds the ones waiting to fire and
   the ones already delivered, newest reminder time first: delivery alone never completes
   a reminder. "Completed" holds the ones the user ticked as done or hid from "In
   progress", most recently completed first; hiding one there removes it from every list,
   and such records are dropped after thirty days. A re-armed ("Reschedule") delivered
   reminder simply fires again. The "Reminders" tab of a room shows only the in-progress
   ones for that room, paged the same way. Cards show the original text decrypted on the
   device and offer jump, reschedule (orange), done (green), hide and, while still
   pending, cancel; a completed card offers "Back to in progress", which clears the done
   mark and keeps the delivery state, so the user reschedules it from there if needed. The list endpoint takes `group`, `offset` and `count` and answers
   with `total`.

What the server knows: who, which message, when, and a ciphertext. Never the text.

## Settings

Administration → Message reminders: `MessageReminders_Enabled`,
`MessageReminders_MaxDays` (365), `MessageReminders_MaxPerUser` (100). No permission:
reminders are a personal tool, available to everyone who can read the message.
