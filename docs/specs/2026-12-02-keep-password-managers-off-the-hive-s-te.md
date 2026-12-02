# Keep password managers off the hive's text fields

LastPass offers to fill the hive's text fields, the card's reply box among them. Every one-line field is a bare
`<input type="text">`, every multi-line box a `<textarea>` (through `TextBox`), many inside a `<form>`, and none
carries the attributes password managers check before they offer to fill. Only the Add project path field has
`autocomplete="off"`, which LastPass ignores. This card puts the four managers' own "ignore this field" attributes on
every text field, through the two shared building blocks: `TextBox` for multi-line boxes, and a new `TextField` in
`components/ui/` for one-line fields. A source check makes a bare one-line `<input>` fail the tests, as a bare
`<textarea>` already does, so a field added later gets the attributes without anyone remembering them.

## Outcome

**What you get:**

- No LastPass icon or fill offer on any of the hive's text fields: the chat reply boxes first (a card's reply box, a
  project chat's Your message), then every Title field, Add an idea, Your own words under a question, Settings'
  notification texts, the Add project path and every Idea box.
- Every text field tells LastPass, 1Password, Bitwarden and Dashlane to stay away, each through its own attribute.
- A one-line field added later gets the same, and a frontend test fails if it's built as a bare `<input>`.
- DESIGN-PRINCIPLES.md's Keys section states the rule beside the TextBox rule.

**How to verify:**

- In a browser with LastPass on, open a card in Refine and click into the reply box, then type in it: no LastPass
  icon in the field and no fill dropdown. Do the same in a project chat's Your message.
- Then click into each of the others: New idea's Title and Idea, Make it an idea's and Make it phases' Title and Idea,
  the Ideas page's Edit and the card's Idea panel, Add an idea (Board and Ideas page), Your own words on a question,
  Settings' Title / Subtitle / Message, and Add project's path. None shows LastPass.
- In the browser's inspector, any of those fields carries `data-lpignore="true"`, `data-1p-ignore="true"`,
  `data-bwignore="true"` and `data-form-type="other"`. (That's the check for the three managers nobody here runs.)
- Add a bare `<input type="text" />` to any component and run the frontend tests: the source check fails and names
  the file. A `type="checkbox"` or `type="radio"` input passes.

## Key decisions

- **One set of attributes, in one module** (new). `components/ui/noPasswordManagers.ts` exports
  `NO_PASSWORD_MANAGERS`: `data-lpignore="true"` (LastPass), `data-1p-ignore="true"` (1Password),
  `data-bwignore="true"` (Bitwarden) and `data-form-type="other"` (Dashlane). `TextBox` and `TextField` both spread
  it, so the list changes in one place when a manager changes its hint. Its own module, not exported from a component
  file, so both import it without one component depending on the other.
- **The attributes go on last** (new). Both components spread `NO_PASSWORD_MANAGERS` after the caller's props, so no
  caller can turn them off by passing its own. They're plain static attributes, on the element from the moment it's
  created and never toggled: 1Password is reported to ignore `data-1p-ignore` added to a field it has already scanned.
- **`TextBox` gets them** (extends). Every multi-line box already is a `TextBox` (the source check in
  `ui/TextBox.test.tsx` sees to it), so the reply boxes, Chat about this, every Idea box, Try it's feedback and the
  Rulebook's boxes get the attributes from this one change. No box changes.
- **A `TextField` building block for one-line fields** (extends). `components/ui/TextField.tsx` renders
  `<input type="text">` with the caller's props and `NO_PASSWORD_MANAGERS`, beside `TextBox` and the same shape:
  `ComponentPropsWithRef<"input">` minus `type`, `ref` passed through as React 19 does, no class and no key handling
  of its own. One-line fields keep the browser's own Enter (DESIGN-PRINCIPLES.md, Keys).
- **A source check keeps bare one-line inputs out** (extends). Mirrors the textarea check: a test beside `TextField`
  reads every non-test `.tsx` under `packages/frontend/src` and fails, naming the file, on an `<input` that isn't a
  checkbox, radio or other type nobody types text into. The repo has no linter; this is what keeps it true.
- **No `autocomplete` attribute** (reuses). The shared parts don't set `autoComplete`; the Add project path keeps its
  own `autoComplete="off"`. The browser's own autofill is outside the brief, and LastPass ignores the attribute anyway.

## Goals

- No password manager offers to fill any field on the hive's page.
- One place in the code decides which attributes say so, and a new field can't miss them.

## Non-goals

- Checkboxes, radios, switches and dropdowns (`<select>`): password managers don't fill them, and they stay native.
- Renaming any field, or changing how any field looks or behaves, Enter included.
- The browser's own autofill and spellcheck, beyond what the four attributes cover.
- Mockup pages under `docs/mockups/`, and the card's running app in Try it: they're not the hive's own page.
- Ignore hints on the `<form>` elements. Every manager's hint works per field, and a field is what the check can see.

## Design

### The two building blocks

```ts
// components/ui/noPasswordManagers.ts
export const NO_PASSWORD_MANAGERS = {
  "data-lpignore": "true",
  "data-1p-ignore": "true",
  "data-bwignore": "true",
  "data-form-type": "other",
} as const;
```

`TextBox` changes one line: `<textarea {...rest} {...NO_PASSWORD_MANAGERS} onKeyDown={keyDown} />`.

`TextField` is the one-line twin, with no props of its own:

```tsx
type Props = Omit<ComponentPropsWithRef<"input">, "type">;
export function TextField(props: Props) {
  return <input {...props} type="text" {...NO_PASSWORD_MANAGERS} />;
}
```

`type` is fixed at `text`, since every one-line field in the hive is one; a field that someday needs `search` or
`email` widens the prop then. Both components' tests check that the four attributes are on the rendered element, and
that a caller passing `data-lpignore="false"` doesn't remove them.

### The nine one-line fields

Each swaps `<input type="text" …>` for `<TextField …>`, keeping every other prop it passes today (`className`,
`value`, `onChange`, `disabled`, `ref`, `aria-*`, `placeholder`, `onFocus` and the rest):

| Field | File |
| --- | --- |
| Your own words, under a question | `components/PendingCard.tsx` |
| Title, in New idea | `components/NewIdea.tsx` (keeps `titleRef`) |
| Title, in Make it an idea | `components/IdeaDraftForm.tsx` |
| Title of phase n, in Make it phases | `components/PhaseListForm.tsx` |
| Title, in Edit on the Ideas page | `components/IdeaItem.tsx` |
| Title, in the card's Idea panel | `components/IdeaPanel.tsx` |
| Add an idea (Board cell and panel, Ideas page) | `components/AddIdea.tsx` |
| Title, Subtitle and Message, in Settings' notification texts | `components/settings/TextsPanel.tsx` (keeps its callback ref) |
| Project path, in Add project | `components/ProjectPathInput.tsx` (keeps `role="combobox"`, its `aria-*`, `autoComplete="off"` and `spellCheck={false}`) |

The native checkboxes and radios stay bare `<input>`s: `ProjectFilter.tsx`, `ui/Switch.tsx`,
`settings/SoundPicker.tsx` and the color swatches in `pages/Projects.tsx`.

### The source check

`ui/TextField.test.tsx` reads sources through Vite's `import.meta.glob` with `?raw`, as `ui/TextBox.test.tsx` does,
leaving out tests and `ui/TextField.tsx` itself. For each `<input\b` it takes the tag up to the next `/>` (JSX inputs
are always self-closing, and an arrow's `=>` holds no `/>`), and calls it bare unless the tag holds a literal
`type="…"` of a kind nobody types text into: `checkbox`, `radio`, `range`, `color`, `file`, `hidden`, `button`,
`submit`, `reset` or `image`. A computed `type={…}` counts as bare. The failure message says to use `TextField` from
`components/ui/TextField.tsx`, citing DESIGN-PRINCIPLES.md, Keys. Like the textarea check, it has a "finds what it is
meant to find" case and a case proving it reads the components, and an `<input` built some other way
(`createElement`, a string) slips past it.

### Docs

- **DESIGN-PRINCIPLES.md, Keys:** after the TextBox bullet, a bullet saying every one-line text field is a `TextField`
  (`components/ui/TextField.tsx`), never a bare `<input>`, while checkboxes and radios stay native, and that a test
  fails on a bare one. Then a bullet saying password managers stay off every text field: `TextBox` and `TextField`
  carry LastPass's, 1Password's, Bitwarden's and Dashlane's ignore attributes, from `NO_PASSWORD_MANAGERS`. In Look,
  the building-blocks line adds "text field".
- **ARCHITECTURE.md, Project Structure:** the `ui/` line adds "text field" after "text box".

## Open questions

- **Q:** These attributes are each vendor's documented hint, not a guarantee: LastPass has been reported to skip
  `data-lpignore` on some fields and fall back on its own guesses from a field's name and id. If a field still shows
  LastPass after this, what then? **Default:** the builder reports that field as a spec issue rather than adding
  tricks of its own (renaming ids, fake roles); the keeper decides, and Try it, where LastPass actually runs, is the
  real check.
- **Q:** Add `autocomplete="off"` to every field too, as many "turn off password managers" guides do? **Default:** no.
  It mostly governs the browser's own autofill, which the brief leaves out, and LastPass ignores it.
- **Q:** The name. **Default:** `TextField`, since DESIGN-PRINCIPLES.md calls these "one-line fields" and their
  multi-line twin is `TextBox`.

## Alternatives considered

- **A spreadable props helper only,** with no `TextField`: each `<input>` adds `{...NO_PASSWORD_MANAGERS}`. Smaller,
  but a field that forgets it looks like one that has it, and a source check can't tell them apart reliably.
  Rejected for the same reason `TextBox` beat a key-handler helper.
- **One attribute on each `<form>`** (Dashlane reads `data-form-type` there too). Covers only fields inside a form,
  and only one manager. Rejected.
- **A page-wide script or observer** that stamps the attributes on every input. Catches everything, but runs after
  the element exists, which 1Password is reported to ignore, and hides the rule from the code. Rejected.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Single agent, Sonnet 5.5.** Two tiny modules, one line in `TextBox`, nine like-for-like swaps, one source check
  modelled on an existing one, and two doc bullets. Every choice is pinned here, so there's nothing for Opus to
  interpret, and the swaps are too few and too small to be worth a brief to a subagent.
