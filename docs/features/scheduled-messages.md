# Scheduled messages

Write a message now, pick a time, and the server posts it then, even if you are
offline. Works in end-to-end encrypted rooms without the server ever seeing the text.

## Model

An encrypted message reaches the server already encrypted, as `t: 'e2e'` plus
`content`; the server only stores it. Scheduling is that same step pulled apart in
time:

1. **Scheduling.** The client builds exactly the payload it would send right now:
   quotes become permalinks, the text goes through the pre-send hooks that encrypt it
   with the room key, and attached uploads carry their own encrypted metadata just as
   the multi-file confirm does. The payload, the upload ids and the time are stored in
   `rocketchat_scheduled_message`. Uploads lose their temporary expiry so they survive
   until the send.
2. **Sending.** A cron job runs every minute and claims due records one at a time with
   an atomic status flip, so several instances never send the same one twice. Each is
   replayed as its author through `executeSendMessage`, or `sendFilesMessage` when
   there are uploads, and the record is marked sent or failed. Stuck records are
   released after ten minutes. Before sending, the author must still be active and in
   the room.
3. **Managing.** The "Scheduled messages" tab of a room lists only the viewer's own
   records for that room. The client decrypts them with the room key to show the text,
   and offers send now, reschedule, edit the text (re-encrypted on the client) and
   cancel, which also deletes the reserved uploads.

What the server knows: author, room, time, size and file ids. Never the text.

Encryption caveat, shown in the tab: the text is encrypted with the room key as of
scheduling time. If the key rotates before the send, members who were in the room keep
it in `oldRoomKeys` and can read the message; members added after the rotation cannot.

## Who and how much

The `schedule-messages` permission (default `admin`, `user`) and the
`ScheduledMessages_Enabled` setting gate the feature. `ScheduledMessages_MaxDays` and
`ScheduledMessages_MaxPerUser` bound how far ahead and how many. Messages must be at
least 30 seconds ahead.

## Where it lives

- Server: `apps/meteor/server/api/v1/scheduled-messages.ts` (endpoints),
  `server/lib/scheduledMessages/dispatchScheduledMessages.ts` (sending),
  `server/cron/scheduledMessages.ts`, `server/settings/scheduled-messages.ts`,
  model `packages/models/src/models/ScheduledMessages.ts`.
- Client: `apps/meteor/client/lib/scheduledMessages/` (payload, scheduling, decryption),
  the "Send later" composer action under `MessageBoxActionsToolbar/hooks/`, the
  `ScheduleMessageModal` and the `ScheduledMessages` contextual bar tab.
