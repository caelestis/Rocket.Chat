# Selecting several messages to forward or delete

Upstream's selection mode exists only to pick messages for export. This fork opens it
from any message's menu ("Select messages") and adds bulk actions to the selection bar
above the composer: Forward, Delete and Done.

## Model

The selection itself is upstream's `selectedMessageStore`; nothing new is stored. The
actions read the ticked messages back from the room's local message store.

- **Forward** reuses the forward dialog, which now takes a list. Unencrypted messages
  travel together as permalink quotes in one message, oldest first; each encrypted one
  is decrypted here and re-sent on its own with its files, as the single forward does
  (`docs/features/e2ee-forward-message.md`).
- **Delete** checks every ticked message against the same rules as the single delete
  (own message, permission, time limit), tells how many will be skipped, asks once and
  deletes the rest one by one.
- **Done** leaves selection mode, as does a completed forward or delete. The bar shows
  these buttons only when selection was started from a message menu; started from the
  export tab it keeps upstream's Select all and Clear buttons, which select whatever is
  currently rendered and mean nothing for bulk actions.

## Where it lives

- `apps/meteor/client/components/message/toolbar/useSelectMessagesAction.ts` enters
  selection mode; `client/views/room/composer/selection/` holds the bar actions.
- `ForwardMessageModal/forwardMessages.ts` splits and forwards a list;
  `client/lib/chats/deleteMessages.ts` plans and runs bulk deletion.
