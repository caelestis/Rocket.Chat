# Rooms without encryption

Upstream gives an administrator no view of which rooms are end-to-end encrypted, and
lets only a member with the right role turn encryption on. This fork adds a tab to
Administration → Rooms that lists the rooms whose messages the server can read, and
lets an administrator encrypt them, one or many, without being a member.

## Model

The **Without encryption** tab lists every channel, private group and direct message
whose `encrypted` flag is not set, with:

- how many of its members own an encryption key pair, out of how many members;
- when the last message was sent;
- when encryption was last turned off there, and by whom. This comes from the room's
  last `room_e2e_disabled` system message, so a room that was never encrypted has
  neither.

**Enable encryption** on a row, or on the selected rows, sets the flag the same way a
room owner would: the room gets its `room_e2e_enabled` system message in the name of
the administrator, and the members' clients create and exchange the room key as usual.
Nobody needs to be online at that moment; the first member who opens the room creates
the key. Messages already in the room stay as they are — see
[history-encryption.md](history-encryption.md) for encrypting those.

A room is listed but cannot be encrypted when:

| Reason | Why |
| --- | --- |
| `public-room` | Encryption does not apply to public channels. Make it private first. |
| `federated` | Federated rooms cannot be encrypted. |
| `no-member-with-key` | No active member owns a key pair, so nobody could create or receive the room key. |

Rooms of any other kind (omnichannel conversations, voice rooms) are neither listed nor
accepted: a request naming one answers `room-not-found` for it.

Once a room is encrypted, members can no longer send it plain text through the regular
message API, which includes bots that post the way users do. Incoming webhooks and
`chat.postMessage` still store plain text; that is upstream behaviour.

With [the encryption lock](encryption-lock.md) on, what this tab turns on cannot be
turned off again by anyone.

## Access

Both the list and the action need the `force-room-e2e-encryption` permission, given to
`admin` by default. It is separate from `view-room-administration` because it reaches
every room of the workspace, including direct messages between other people. Without
it the tab is not shown.

## Endpoints

- `GET /v1/e2e.unencryptedRooms` — `filter` (name, or a username for direct messages),
  `types` (`c`, `p`, `d`), `sortBy` (`name`, `lm`, `usersCount`), `sortDirection`,
  `offset`, `count`.
- `POST /v1/e2e.enableRoomsEncryption` — `{ rids }`, up to 500. Answers
  `{ enabled, skipped }`; each skipped room carries its reason, one of the three above,
  `room-not-found` or `already-encrypted`. A room that cannot be encrypted never fails
  the batch.

## Where it lives

- `apps/meteor/server/api/v1/e2e-rooms-encryption.ts` — the endpoints.
- `apps/meteor/server/lib/e2e/listUnencryptedRooms.ts`, `enableRoomsEncryption.ts`,
  `roomEncryptionBlocker.ts`, `encryptionCandidates.ts` and their tests.
- `apps/meteor/client/views/admin/rooms/UnencryptedRoomsTab/` and `encryption/` — the tab.
- `packages/models`: `Rooms.findPaginatedUnencryptedByTypesAndNameContaining`,
  `Subscriptions.countActiveUsersWithPublicE2EKeyByRoomIds`,
  `Messages.findLatestOfTypeByRoomIds`.
