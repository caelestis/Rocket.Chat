# Groups in common

A person's full profile (the contextual bar opened from a message, the member list or
a direct message) lists the channels, private groups, teams and discussions the viewer
shares with them, each one a link to the room.

## Model

`GET /v1/users.commonRooms?userId=<id>` returns `{ rooms }`, sorted by name. The server
takes the caller's own subscriptions of type `c` and `p`, keeps those the other user is
subscribed to as well, and reads the rooms' names and types.

- Only rooms the caller is a member of are ever looked at, so the answer holds nothing
  the caller could not already read in those rooms' member lists. No extra permission
  is asked for.
- Direct messages are left out: the two people know they talk to each other.
- The list is not shown on one's own profile.

## Where it lives

- `apps/meteor/server/api/v1/users-common-rooms.ts` is the endpoint. It uses existing
  model methods only.
- `apps/meteor/client/views/room/contextualBar/UserInfo/UserInfoCommonRooms.tsx` is the
  section, mounted by `UserInfoWithData.tsx` through the `children` of `UserInfo`
  (`packages/ui-client`), which is the only change to a shared component.
