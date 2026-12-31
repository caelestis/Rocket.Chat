# Encrypting the history of a room

Turning end-to-end encryption on protects the messages sent from then on. Everything
the room held before stays readable on the server: messages, file names, the files
themselves. Upstream has no way to change that. This fork lets an administrator have
the server encrypt that history, from Administration → Rooms.

## Model

The server cannot use the room key: only the members' clients know it. So for each run
it makes a key of its own, the **history key**:

1. It generates an AES key with an id that starts with `history-`.
2. It wraps the key for every member who owns a key pair and appends it to that
   member's `subscription.oldRoomKeys` — the list clients already use to read messages
   sent under a previous room key. No client needs to learn anything new: web and
   mobile find the key by the id in the message and decrypt.
3. Only then it rewrites the messages, oldest first, into the exact shape a client
   would have sent: `t: 'e2e'`, the text and attachments inside `content`, nothing
   readable left on the message.
4. When the room is done the key is dropped. The server never holds the room key, so
   it cannot read anything sent after encryption was turned on.

A member who gets a key pair later, or joins later, receives the history key from the
other members together with the room key, as with any old room key.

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

### What is not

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

A web client that shows the room while it is encrypted holds the messages as they were,
with links to files that no longer exist. When a run ends, whatever its outcome, the
server has those clients load the room again (the `messagesImported` room event, the one
an import ends with), so the old files open without a page reload.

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

A run gives a sign of life every few seconds. One that stayed silent for two minutes
is shown as `interrupted` and the room can be started again. Starting again is always
safe:

- a message is either still in the clear or already encrypted under a key its readers
  hold, never in between: the key is handed out before the first message is touched,
  and each message is replaced in one write that is skipped if someone changed the
  message meanwhile;
- a file stored in the clear is deleted only after no message points at it any more,
  and an encrypted copy remembers what it replaces until that is gone, so the next run
  finishes or discards what the dead one left.

A new run makes a new key. Running it on a room with nothing in the clear finishes at
once and hands out no key.

Two things can still go wrong, both only when two rare actions meet in the same
instant:

- a member who resets the room key, or accepts a suggested one, in the very moment the
  history key is being handed out can end up without the history key: both write the
  member's whole list of old keys;
- in a deployment with several instances, a run that was silent for two minutes while
  still alive, and was then started again on another instance, competes with the new
  run for the copies of the files it is working on.

A server killed while it stores a copy in GridFS can leave the pieces of that copy
behind. They are ciphertext, and the same happens to any upload cut short.

`GET /v1/e2e.encryptedRooms` (`filter`, `sortBy` `name`|`lm`, `sortDirection`,
`offset`, `count`) lists the encrypted rooms for the **History encryption** tab: whether
each still stores messages in the clear, and its last run. Both endpoints need
`force-room-e2e-encryption`.

The tab offers a run only where it has something to do: in a room that still stores
messages in the clear, or whose last run failed or was interrupted. The endpoint itself
accepts any encrypted room.

## Keeping the history key

- `resetRoomKey` keeps the ten most recent old room keys of a member; history keys are
  kept on top of those, however many room keys come later.
- A member who accepts a suggested room key keeps the old keys they already have and
  gains the suggested ones they lack. Upstream dropped the suggested ones as soon as
  the member had any, which would lose real old keys for someone who holds only a
  history key.
- The web client reads `oldRoomKeys` once, when a room becomes ready. It now also
  takes in keys that arrive later, so a member does not have to reload when the
  history of an open workspace is encrypted.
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
  each with its test.
- `apps/meteor/server/api/v1/e2e-rooms-encryption.ts` — the endpoints.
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
