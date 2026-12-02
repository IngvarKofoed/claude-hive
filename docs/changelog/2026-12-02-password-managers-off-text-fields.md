# Password managers kept off every text field

Every text field on the page now carries LastPass's, 1Password's, Bitwarden's and Dashlane's "ignore this field"
attributes, through `TextBox` for multi-line boxes and the new `TextField` for one-line fields. A source check fails
on a bare one-line `<input>`, so a field added later can't miss them. Spec:
`docs/specs/2026-12-02-keep-password-managers-off-the-hive-s-te.md`.

## Detail
- **Extends `text-box-keys`:** the same source-check approach (a glob of the components read as text), now for
  `<input>` in `ui/TextField.test.tsx`. Checkboxes, radios and other non-text literal types pass; a computed
  `type={…}` counts as bare. An `<input>` built with `createElement` or a string slips past it.
- **No `autocomplete` attribute and no hint on `<form>`s:** `autocomplete` governs the browser's own autofill, outside
  the brief, and LastPass ignores it. Every manager's hint works per field, and a field is what the check can see.
  The Add project path keeps its own `autoComplete="off"`.
- **LastPass may still guess from a field's name or id,** so Try it with LastPass is the real check. 1Password,
  Bitwarden and Dashlane are only checked by attribute, never with the extension.
- **Not covered:** mockup pages and the card's running app in Try it.
- **Checked in a running page** (a scratch hive, Playwright reading each field's attributes): Add project's path,
  which also keeps `autocomplete="off"` and its folder completion; New idea's Title and Idea; Add an idea on the Board
  and the Ideas page; the Ideas page's Edit; an Ideas card's Idea panel; Settings' Title, Subtitle and Message; a new
  project chat's message box. Make it an idea, Make it phases, a card's reply box and a question's Your own words
  need a running Claude session, so only the unit tests and the source check cover them. No LastPass extension ran.
