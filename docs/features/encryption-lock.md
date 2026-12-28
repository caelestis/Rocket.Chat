# Keeping encryption on

Upstream lets a room owner turn end-to-end encryption off again, and lets either side
of a direct message do the same. `E2E_Force_Encryption_For_Private_Rooms` only covers
the moment a private room is created. This fork adds a lock for what happens afterwards.

## Model

With `E2E_Prevent_Disabling_Encryption` on (Administration → Settings → End-to-end
encryption), a room that is encrypted stays encrypted:

- nobody turns its encryption off, whatever their role or permission, in a private
  room, a team, a discussion or a direct message;
- nobody makes it public, because encryption does not apply to public channels and the
  change would leave its new messages in the clear.

Turning encryption **on** is never blocked, and rooms that are not encrypted are left
alone. The setting is off by default and has no effect while `E2E_Enable` is off.

The lock is one function, `assertRoomEncryptionStaysEnabled`, called from the two
places that write the change (`saveRoomEncrypted`, `saveRoomType`) and from the
validators of `saveRoomSettings`, so a request that also carries other settings fails
before any of them is saved. Every route goes through those: `rooms.saveRoomSettings`,
`groups.setEncrypted`, the DDP method and the admin room editor. The error is
`error-encryption-cannot-be-disabled`.

In the client the **Disable E2E encryption** action of such a room is marked as
disabled, with the reason as its tooltip. The room menu leaves disabled actions out, so
there the entry is simply gone; **Enable E2E encryption** stays where it was.

## What it does not cover

- Rooms created unencrypted. Use `E2E_Force_Encryption_For_Private_Rooms` and
  `E2E_Enabled_Default_DirectRooms` for that.
- `E2E_Allow_Unencrypted_Messages`, which lets integrations post plain text into
  encrypted rooms. Keep it off if every message must be encrypted.

## Where it lives

- `apps/meteor/server/lib/e2e/assertRoomEncryptionStaysEnabled.ts` and its test.
- `apps/meteor/server/settings/e2e.ts` for the setting.
- `apps/meteor/client/hooks/roomActions/useE2EERoomAction.ts` for the menu entry.
