# Translating encrypted messages

Upstream auto-translate runs on the server when a message is saved, so it cannot work
in an end-to-end encrypted room: the server holds ciphertext only, and turning
encryption on switches auto-translate off for the room. This fork translates such
messages from the reader's side.

## Model

1. The reader's browser already holds the message decrypted. It sends the text, and
   only the text, to this workspace's endpoint `POST /v1/autotranslate.translateText`
   with the language to translate into.
2. The server passes it to the provider configured for auto-translate (Google
   Translate with the workspace's API key, or DeepL, Microsoft, LibreTranslate) and
   returns the result. The key never reaches a browser. The server neither stores nor
   logs the text or its translation.
3. The browser keeps the translation in memory, keyed by message, and shows it under
   the message with a "visible only to you" label and a dismiss button. A reload drops
   it. Nothing is written to the message, so nobody else sees it or learns it was asked
   for.

The message body and the captions of its files are translated; quoted messages are
not. Emoji, code, links, `@mentions` and `#channels` come back as they were written:
the request goes through the same tokenizer the provider uses for stored messages. The
target language is the one upstream auto-translate would use: the room's
auto-translate language if one was chosen, otherwise the reader's interface language.

### What it means for encryption

For the request, the text leaves end-to-end encryption: it travels over TLS to this
server and from there to the translation provider. That is the price of using an
external translator and the reason the feature has its own switch, off by default.
Only what a reader explicitly asks for (or the rooms they switched to automatic
translation) is sent; everything else stays encrypted end to end as before.

## Two ways to use it

- **Translate** in a message's menu translates that one message. If it is already in
  the reader's language, a toast says so and nothing is added under it.
- **Translate messages automatically** in the room menu of an encrypted room turns on
  translation of what others write in that room, for this browser only. Messages are
  translated as they are rendered, one request at a time; those already in the reader's
  language and those the provider failed on show nothing. The choice is remembered in
  `localStorage` (room ids only).

## Who can use it

- `AutoTranslate_Enabled` and `AutoTranslate_E2EE_Enabled` (Administration → Settings →
  Message → Auto-Translate) must both be on, and a provider configured there.
- The user needs the `auto-translate` permission, the same as for upstream
  auto-translate. It is granted to `admin` only by default.

The endpoint takes up to 10 texts of at most 10 000 characters per request and 120
requests per minute per user.

## Where it lives

- `apps/meteor/server/lib/autotranslate/translateText.ts` and
  `apps/meteor/server/api/v1/autotranslate-translate-text.ts` on the server.
- `apps/meteor/client/lib/encryptedTranslation/` holds the in-memory store and the
  request; `MessageEncryptedTranslation.tsx` renders the result,
  `useTranslateEncryptedMessageAction.ts` and `useEncryptedAutoTranslateRoomAction.ts`
  are the two entry points.
