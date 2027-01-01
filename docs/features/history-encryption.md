# Encrypting the history of a room

Turning end-to-end encryption on protects the messages sent from then on. Everything
the room held before stays readable on the server: messages, file names, the files
themselves. Upstream has no way to change that. This fork lets an administrator have
the server encrypt that history, from Administration → Rooms.

## Model

The server cannot use the room key: only the members' clients know it. So for each run
it makes a key of its own, the **history key**:

1. It generates an AES key with an id that starts with `history-`.
2. It wraps the key for active members with a usable public key and appends it to
   each member's `subscription.oldRoomKeys`. Clients use the id in a message to
   select its key. At least one member must receive the key before any message
   can be encrypted.
3. Only then it rewrites the messages, oldest first, into the exact shape a client
   would have sent: `t: 'e2e'`, the text and attachments inside `content`, nothing
   readable left on the message.
4. When the room is done the key is dropped. The server never holds the room key, so
   it cannot read anything sent after encryption was turned on.

Members who set up their keys later need a client that holds the history keys
to come online. The web client can send just the missing history keys even if
the recipient already created the current room key. Opening order does not
determine access. If no member has a usable copy, rerunning the job cannot
recover previously encrypted text.

### What is encrypted

- Messages people sent, including thread replies, edited messages and the copies kept
  by `Message_KeepHistory`.
- The copy of the text inside a "message pinned" notice.
- Files, when `E2E_Enable_Encrypt_Files` is on, whatever their size: each file is read,
  encrypted with a key of its own and stored again under a new id with a hashed name,
  like a file a client encrypts before uploading. The message then points at the copy,
  and the original and its thumbnails are deleted. The file key travels inside the
  encrypted message.
- The copies of a deleted message that the workspace keeps (`Message_KeepHistory`, and
  always for a deleted thread parent), with their files. The copy of a file that was
  hidden with its message stays hidden, and what is left of the deleted message itself
  forgets the name of the file.

The migration also clears residual translations, rendered text and file references
on deletion markers. It rebuilds the room preview from visible main-room messages
(including replies explicitly shown there), or removes it when `Store_Last_Message`
is off. This cleanup also runs when the room has no messages left to encrypt.

### When file encryption is disabled

When `E2E_Enable_Encrypt_Files` is off, the confirmation dialog shows the number
of files in the selected rooms. Messages with files stay together with their
originals. Other eligible messages can still be encrypted. If any file messages
are deferred, the run ends as `failed` with `error-e2e-history-files-disabled`.
A run with only deferred messages generates no history key.

Turn on file encryption and start the affected rooms again. Older runs could
leave a file in cleartext next to an encrypted message. A retry migrates those
files and updates their visible references while preserving the encrypted body
byte for byte. The web client uses the replacement metadata to open the files.

### What is not encrypted

- Messages with interactive blocks (buttons from apps). Their blocks live outside the
  encrypted content, so encrypting the text would hide nothing.
- System messages (joins, topic changes, …), as in any encrypted room.
- Files whose record is gone and files that belong to another room. They are counted
  as skipped and their messages are still encrypted.
- Copies of the content elsewhere: a quote of it in another room, a moderation report,
  a backup.

### What changes for the members

The history reads as before. Search no longer finds the old messages and their link
previews are gone, as for any encrypted message.

After migration the server asks clients viewing the room to fetch the changed
messages via the `messagesImported` event. A web client showing a forwarded file
can also watch the source room for this event while the original is still there.

Every rewritten message counts as changed, so an app that keeps its own copy of a room,
as the mobile apps do, downloads that room's history again the next time it opens it.
For a room of tens of thousands of messages that takes a while.

It cannot be undone: the plain text and the original files are gone from the database
and the file store. Take a backup first, and try one room before a bulk run.

### Files are replaced only on proof

Deleting the original is the one step nothing can take back, so it is the last one and
it depends on two checks:

1. the store handed over exactly as many bytes as the file was uploaded with. A store
   that errs, stops answering for a minute, or answers with something else than the
   file fails this;
2. after the encrypted copy is stored, the store gives it back and it is, byte for
   byte, what was written.

When either fails nothing changes: the message stays in the clear with its file, the
copy is discarded and the run goes on with the next message. Such a message is tried
again on the next pass and by every later run; until it succeeds the run ends as
`failed`, saying how many messages are left and why the last one failed. Encrypting the
text while leaving the file would be worse: nothing would ever come back for the file.

### Quotes

A quote is a copy of the quoted text kept on the quoting message. Clients do not store
one in an encrypted message; they build it from the link in the text each time. So:

- a quote of a readable message of the same room, linked under the workspace's current
  `Site_Url`, is dropped: every reader's client builds it again;
- any other quote stays, inside the encrypted content: a message forwarded from another
  room, a quote of a message deleted since, a link under an address the workspace no
  longer has. It is all its readers have of the quoted message. The link nobody sees
  that clients put in front of a quote is taken out of the text, so that a reader who
  can still reach the original does not get the quote twice.

A successful migration retires the original download URL. The new upload keeps
`historySourceId`, the id of the original. The web client uses
`POST /v1/e2e.resolveHistoryFiles` to obtain the encrypted metadata and replacement
path for files in saved quotes and forwards. The reader needs both membership and
access in the source room, as well as a usable history key to read the file.
For old migrations without a mapping, the server requires a unique match for the
file name hash and size on the original message. Hidden or expired uploads,
uncommitted copies and ambiguous matches are excluded. External bookmarks to
removed originals still return 404.

### Messages of every age

- Before 4.0 a message named its file in `file` only; it is handled as a list of one.
- Thumbnails were marked as such on the upload record from late 2022 and in the message
  from 2026. For older ones the only sign is the attachment, which shows one file as
  the preview of another; they are recognised by that and removed with their image.
- A file that no attachment of its message shows gets a plain file attachment, so the
  message still leads to it.

## Runs

`POST /v1/e2e.encryptRoomsHistory` with `{ rids }` starts it. A room that is not
encrypted yet is encrypted at once, so nothing new is stored in the clear while it
waits; then the rooms are processed one at a time in the background, in the server
process that took the request. The answer is `{ started, skipped }`, with the same
reasons as [enabling encryption](unencrypted-rooms-administration.md) plus
`already-running`.

Each room has one record in `rocketchat_e2e_history_encryption`, its last run: who
started it and when, `queued` → `running` → `done` or `failed`, how many messages were
found and encrypted, how many files were stored again or skipped, how many members
received the key. A run is `done` only when no message is left in the clear;
otherwise it fails and says how many are left.

The job sends a heartbeat every 15 seconds. After two minutes of silence the
administration page shows `interrupted` and allows another run. A new run id
identifies the owner of the queued or running job. Progress, heartbeat and
completion writes must match that id. After a slow transfer the worker checks
ownership again before committing the replacement and before removing files.

The server distributes the new key before rewriting messages. Each update checks
the message version read by the worker. If someone edited it, the worker can try
again on the next pass. References on other messages keep the original file
alive. An interrupted replacement carries its original ids until a later run can
finish cleanup or discard an unused copy. A retry that only fixes a preview or a
deletion marker issues no new key.

A server killed while it stores a copy in GridFS can leave the pieces of that copy
behind. They are ciphertext, and the same happens to any upload cut short.

`GET /v1/e2e.encryptedRooms` (`filter`, `sortBy` `name`|`lm`, `sortDirection`,
`offset`, `count`) lists the encrypted rooms for the **History encryption** tab: whether
each still stores messages in the clear, and its last run. Both endpoints need
`force-room-e2e-encryption`.

The tab also allows retries when a stale preview needs rebuilding, file messages
are pending, or the last run failed or was interrupted. `POST /v1/e2e.countHistoryFiles`
uses the same administration permission. Enabling encryption is conditional on
the previous room state, so concurrent requests produce one system message.

## Keeping the history key

- `resetRoomKey` retains ten previous room keys and all history keys. A reset
  preserves keys delivered while it was preparing its update. Accepting a
  suggestion merges the suggested keys into the current subscription in one
  write, deduplicating by key id.
- `GET /v1/e2e.historyKeyRecipients` lists active members with a current room key
  who still need one or more of the caller's history keys. A member can send
  the missing keys wrapped for the recipient via `POST /v1/e2e.provideHistoryKeys`.
  The server checks membership, the recipient's public key and the caller's key
  ids. Repeated delivery leaves the first copy and the current room key intact.
- The web client loads old keys when the room becomes ready. An additional
  subscription update containing new ids during that read triggers another
  read. A waiting message is retried when the stored room, key id and IV match
  the encrypted version. An older copy under the same message id cannot consume
  the pending update.
- A message can reach the web client before its history key does: a client that was
  offline during the run asks for the changed messages and for its subscriptions at
  the same time when it reconnects, and a member who had no key pair during the run
  receives the history key only when another member shares it. Upstream reads a
  message under an unknown key with the room key and marks it as failed for good.
  A message under a history key the room lacks is kept unread instead (it shows as
  an encrypted message), the room remembers it, and reads it once the key and the
  message are both there: when the key arrives for a message already in the message
  store, or when a message that was still being received at that moment reaches the
  store, which the room follows only while such a message is expected, a minute at
  most. The notice of a pinned message waits the same way. History keys are told
  from room keys by their id (`isE2EHistoryKeyId`); messages under any other unknown
  key, or under a history key the member could not open, are read as before.
- What this does not cover: copies of a waiting message held outside the message
  store (the thread, pinned and starred panels) stay unread until they are fetched
  again, and so does a quote built from a message that was waiting.

## Where it lives

- `apps/meteor/server/lib/e2e/history/` — `historyKey.ts` (the key, wrapping, content
  and file encryption), `toEncryptedMessage.ts` (the stored shape), `storedFile.ts`
  (reading a file from its store), `reencryptMessageFiles.ts`,
  `encryptRoomHistory.ts` (one room), `historyEncryptionQueue.ts`,
  `startRoomsHistoryEncryption.ts`, `listRoomsHistoryEncryption.ts`, `runLiveness.ts`,
  `resolveHistoryFiles.ts`, `shareHistoryKeys.ts`,
  each with its test.
- `apps/meteor/server/api/v1/e2e-rooms-encryption.ts` and `e2e-history.ts` — the endpoints.
- `apps/meteor/client/lib/files/useQuotedHistoryFile.ts` — resolving saved attachments.
- `apps/meteor/server/lib/e2e/functions/resetRoomKey.ts` and
  `handleSuggestedGroupKey.ts` — keeping the key.
- `apps/meteor/client/lib/e2ee/rocketchat.e2e.room.ts` (`refreshOldRoomKeys`, messages
  awaiting a history key).
- `packages/core-typings/src/IE2EHistoryEncryption.ts` — the run record and the naming
  of history keys, shared by server and client.
- `apps/meteor/client/views/admin/rooms/EncryptedRoomsTab/` and `encryption/` — the tab.
- `packages/models`: `E2EHistoryEncryptions`, and on `Messages`, `Uploads`,
  `Subscriptions`, `Rooms` the methods named after plaintext history, replaced files
  and old room keys.
