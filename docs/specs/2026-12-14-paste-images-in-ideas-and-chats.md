# Paste images in ideas and chats

You can paste an image (Cmd+V, or a file dragged from Finder) into every box where you write to the hive. On the iPhone, a photo button does the same. The session that gets your words also gets the image itself, and so does every later role that gets those words. The hive stores each image once, as a file in its own data folder, owned by a card or a project chat. In the stored text, an image is a marker line, `[[image:<id>]]`. Whatever carries your words therefore carries their images too: the chat copies later roles read, Send back's way to the developer or the spec writer, and Retry's stored message. Only the session runner turns a marker into the real image, as it hands a message to Claude Code. Images never land on main. The spec writer puts what matters in them into words.

## Outcome

**What you get:**

- An image you paste or drop goes into the box you're writing in. It shows as a thumbnail with ✕ until you send. This works in New idea, an idea's Edit, Make it an idea, Make it phases, the reply box in Refine, Mockup and Spec, a project chat, a question's own words and Chat about this (on the card page and on Home), and Try it's Send back. On the iPhone, a photo button in the dock and in the forms picks from Photos.
- A message can be images alone, or images with words. The session sees the images with your message. Later roles see them too, with the chats, ideas and feedback they're given. A message that would carry more than 20 images, or more than 12 MiB of them, carries the newest, and a line says the earlier ones were left out.
- Sent images show as thumbnails above your words wherever your words show: chat bubbles, answers, feedback, the idea, look-backs and History. A click opens one full size.
- Images stay in the hive with their card or chat, and go when it's deleted.

**How to verify:**

- On a card in Refine, paste a screenshot with Cmd+V and press Send with no words. A bubble holding just the thumbnail appears, and the product owner's reply talks about what the screenshot shows.
- Drop a PDF on the same box. Nothing is added, and a red line says "Only images go in: notes.pdf isn't one."
- Add an idea with a pasted sketch and start it. The product owner's opening refers to the sketch. Carry the card on to Spec and ask the spec writer what the sketch shows: it answers from the image.
- Make an idea from a project chat that holds an image, then delete the chat. The card's copy of the chat still shows the image.
- In Try it, Send back a bug with a screenshot. The developer's session on the Sessions page shows `[image]` in the message that carries your feedback.
- Click a sent thumbnail. It opens full size with "1 of 2"; ‹ › and the arrow keys step, and Esc closes it. Delete the card: `GET /api/images/<id>` for its images then answers 404.
- In the iPhone app, tap the photo button in a card's dock and pick a photo. It appears in the tray, and Send delivers it.

## Key decisions

- **Images ride inside the words, as marker lines** (new). Text you send stores each image as its own `[[image:<uuid>]]` line after your words. That covers a chat event's text, an idea's text, an answer, Send back's words, `Card.feedback`, `Amendment.words` and an issue's `answer.words`. Every path that carries your words now carries their images, with no new field on any body or row. The page splits the markers back out for display.
- **Only the runner turns markers into images** (extends). `SdkRunner`'s `InputQueue` builds a message's content blocks from its markers, both when the message starts a turn and when it joins one that's running. `TurnRequest.message` and `push()` stay strings. So `lastMessage`, Retry, follow-ups and a message held for the limit all keep their images, and the fake runner in tests sees the markers. The runner also caps each message at its newest 20 images and 12 MiB. A first message built from long chats then stays under the API's limit on request size, and Retry can't get stuck on it.
- **An answer's images come as a follow-up message** (new). An `AskUserQuestion` result can only be text. The answer goes back as today, with "(with 2 images, in my next message)" in place of the markers. The hive then delivers the images as a message that joins the running turn. Chat about this works the same way. The build checks with a real turn that this message reaches the session before it reports. When a later result of the turn brings no report, the report an earlier result brought stands.
- **One stored file per image, owned by a card or a chat** (new). Each image is a row in a new `images` table plus a file at `<dataDir>/images/<id>`. It's pending until a send claims it for its card or chat. A chat's copy on a card clones the files (copy-on-write) under new ids, so deleting the chat leaves the card's copy whole.
- **Uploads are JSON** (reuses). `POST /api/images` takes `{ data }` in base64, so the guard's rule that every request body is JSON stays as it is. Only this route gets a larger JSON limit.
- **Downscaled in the browser, never on the server** (new). The page keeps an image as it is when it's PNG, JPEG, GIF or WebP, at most 2000 px on its long edge and at most 3.75 MiB. Anything else it redraws on a canvas to fit, which turns an iPhone's HEIC into JPEG. The one stored copy is what Claude sees and what the full-size view shows. No image library is added.
- **One composer hook, one display component** (new). `useImageTray` and `ImageTray` give every box paste, drop, the tray and the photo button. `YourWords` and `ImageViewer` show sent images everywhere your words show. Markdown keeps its rule that it never loads images, since markers aren't Markdown.
- **The spec writer turns images into words** (extends). One rule in `roles/spec-writer.md`: what matters in an image goes into the spec in words, and the spec never points at an image.

## Goals

- Show Claude what you see, where you're already writing, without saving a file and typing its path.
- Images follow your words, so no role misses one an earlier role saw.

## Non-goals

- Images landing on main, or in any file of the repo.
- Drawing on or editing an image, other kinds of file (PDF, text, video), and images in Claude's replies.
- An Add image button on the Mac. Paste and drop are the Mac's way in.
- The Sessions page showing image thumbnails. Its feed keeps showing an image block as `[image]`, as `promptText` in `sessions/feed.ts` already does.
- The rulebook.

## Design

### The marker

The marker is defined once, in `packages/shared/src/images.ts`:

- **`joinImages(words, ids)`:** the words, a blank line, then one `[[image:<id>]]` line per image. With no words, it's the marker lines alone.
- **`splitImages(text) → { words, ids }`:** finds every marker, in order, and gives back the words without them.
- **`imagesAsWords(text)`:** turns each marker into "(image)".
- **Limits:** `IMAGE_MAX_EDGE = 2000`, `IMAGE_MAX_BYTES = 3_932_160` (3.75 MiB, which is 5 MiB in base64, the API's limit per image) and `IMAGES_PER_BOX = 10`.

Some places cut your words to one line or quote them about another card. Those go through `imagesAsWords` first, so a marker is never cut in half or sent where it doesn't belong:

- `oneLine` on your words;
- `titleFromIdea` (a project chat's title is taken from its first message);
- Home's lines and the notification texts built from them;
- `chats/summary.ts`;
- the planner's list of the project's other cards, which carries their idea text.

### Storing

The new `images` table has `id` (uuid), `owner_kind` (`card`, `chat`, or null while pending), `owner_id`, `media_type`, `bytes` and `created_at`. Each image's file is `<dataDir>/images/<id>`, where `dataDir` is the folder of `HIVE_DB`. `ImageStore` in `packages/backend/src/images/store.ts` owns both:

- **`add(bytes)`** checks the size. It reads the media type from the file's first bytes and ignores what the page says it is: PNG `89 50 4E 47`, JPEG `FF D8 FF`, GIF `GIF8`, WebP `RIFF…WEBP`. It writes the file and a pending row.
- **`claim(text, owner)`** runs in the same transaction as the write of the text. Each marker's id must be pending, or already owned by this owner (an Edit, or Send back's words put back in the box). Anything else is refused with a 400: "An image in it is gone. Paste it again." The text isn't stored then, and the page keeps the box as it was.
- **`cloneInto(text, owner)`** copies each marker's file with `COPYFILE_FICLONE` to a new id owned by `owner`, and gives back the text with the markers rewritten.
- **`read(id)`** gives the media type and the bytes, or null.
- **Deleting a card or a chat deletes its image rows,** in `HiveDb.deleteCards` and `deleteChat`, in the same transaction as the other rows. The files are unlinked after the commit. Removing a project goes through both, so its images go too.
- **The sweep** runs at startup and hourly. It deletes pending rows older than 24 h with their files. At startup it also deletes files that have no row, which takes anything a failed unlink left behind.

The images stay through Park, Done and every look-back, as long as their card or chat exists. An Edit that drops an image from an idea doesn't delete it: the image stays with the card until the card is deleted.

### Upload and serving

- **`POST /api/images`** takes `{ data }` and answers `{ id }`. This route gets its own `express.json({ limit: "6mb" })`, mounted before the global 1 MB one. A file over the size limit gets a 413. A file that isn't one of the four types gets a 415: "Only PNG, JPEG, GIF and WebP images go in."
- **`GET /api/images/:id`** serves the file with its media type, `X-Content-Type-Options: nosniff` and `Cache-Control: private, max-age=31536000, immutable`. An id never changes what it holds. An unknown id gets a 404.
- **There's no DELETE.** A tray's ✕ only drops the image from the box, and the sweep deletes it later.
- **Both routes sit behind the guard,** like every route, so the iPhone reaches them over Tailscale.

### In the boxes

**`prepareImage(file)`** (`frontend/src/components/images.ts`):

- It refuses a file that isn't an image.
- It decodes the file with `createImageBitmap`.
- It keeps the file as it is when it's within the type, edge and byte limits above.
- Otherwise it redraws it on a canvas at most 2000 px on its long edge: as PNG for a PNG or GIF source while that stays under the byte limit, else as JPEG at 0.85.

**`useImageTray()`** holds a box's images while you write:

- each image is uploading, ready with its id, or failed;
- `add(files)`, `remove(id)`, `clear()`, and `set(ids)` for a box that's refilled;
- `busy`, true while any upload runs;
- the box's red line;
- the handlers for paste and drag.

It handles input like this:

- **Paste** adds the clipboard's image files whenever it holds one: with a Finder copy's file name, or a browser copy's HTML, beside it. It skips them only when the clipboard also holds both `text/plain` and `text/html`, as a spreadsheet's or Word's copy does. Then the text pastes as usual, which is what you'd want there.
- **Drag** over the box puts a dashed ring on it and the line "Drop to add the image".
- **A file that isn't an image** gives "Only images go in: notes.pdf isn't one." Several give "Only images go in: a.pdf, b.txt aren't."
- **An eleventh image** gives "Ten images at most."
- **A failed upload** drops the image and says why.

**`ImageTray`** shows the images as a row of thumbnails above the box, each with a ✕ button named "Remove image", dimmed while it uploads. On a device without touch, "Paste or drop images" ends the box's label row; a box with no label row gets a row for it. **`PhotoButton`** shows only on touch (`useTouch()`). It's an `<input type="file" accept="image/*" multiple>` behind:

- an icon button that starts the dock's row (card reply, Try it, project chat);
- an "Add a photo" button under the box in the forms (New idea, Edit, Make it an idea, each phase, a question's own words).

iOS offers Photo Library, Take Photo and Choose File. A paste on iOS goes through the same handler, wherever iOS hands the page the file.

**Send** is enabled with words, images or both, and greyed with "Wait for the images to finish." while `busy`. The page sends `joinImages(words, ids)` as the text, in the bodies that exist today. Each box gets the hook:

- `NewIdea.tsx`, `IdeaItem.tsx` and `IdeaPanel.tsx` (Edit, filled with `set` from the idea's markers);
- `IdeaDraftForm.tsx`, and each phase in `PhaseListForm.tsx`;
- `Chat.tsx`, on the desktop form and in `DockedFooter`;
- `ProjectChatPane.tsx`;
- `PendingCard.tsx`: each question's own-words field, and Chat about this. A question you answer with an option sends no images;
- `TryItFeedback.tsx`. Edit after a failed pick refills the tray from the stored words.

Esc's `rememberSent` keeps the joined text, so bringing your message back refills the box and its tray together.

An idea still needs a title, but its text may be images alone. Send back may be images alone too. The checks that refuse empty words today pass a text that holds only markers, so they don't change.

### Showing them

**`YourWords`** (`components/YourWords.tsx`) splits the text. It shows the images as a row of thumbnails, cropped from the top and loaded lazily, above the words, rendered as each place renders them today. Each thumbnail is a button that opens the viewer. A message of images alone gets a bubble that holds only them. `YourWords` goes wherever the page shows your words:

- `ChatItems` for `from: "you"`, which covers the card's chats, look-backs, History's visits and the project chat;
- the idea: `IdeaItem`, `IdeaView` and Home's `TheIdea`;
- Try it's stored words, `EarlierFeedback` and `Rounds`;
- an amendment's words;
- an issue's answer words.

**`ImageViewer`** (`components/ui/ImageViewer.tsx`) is a `<dialog>` opened with `showModal()`, carrying `data-takes-escape`:

- the image fitted to the window;
- "1 of 2" and who, lane and time ("You · Refine · 10:41");
- ‹ › and the arrow keys step through that message's images;
- Close and Esc close it.

On the phone it fills the screen, with Close at the bottom. It has no motion, so there's nothing to still under Reduce motion. The thumbnail sizes, the tray's gap and the drop ring's color are new role tokens in `tokens.css`, with dark values where they differ.

### To the session

`SdkRunner` gets `ImageStore.read` in its constructor, and so does the runner `ProjectChats` uses. `InputQueue.push(text)` builds the content with `toUserContent(text, read)` (`sessions/userContent.ts`):

- text with no marker goes as a string, as today;
- otherwise the content is text blocks and `{ type: "image", source: { type: "base64", media_type, data } }` blocks, in the text's order;
- a missing image becomes the text "(an image that's no longer in the hive)";
- a message keeps its last 20 images in its own order, which in a chat transcript means the newest, while their bytes stay within 12 MiB (`MESSAGE_IMAGES_MAX`, `MESSAGE_IMAGE_BYTES_MAX` in `sessions/userContent.ts`). Every image before them becomes the line "(an earlier image, left out)". Twelve MiB is 16 MiB in base64, which leaves room under the API's limit of about 32 MB per request for the conversation's earlier turns.

Because every message is built from stored words, these carry images without any further change:

- your message, and an answer or Chat about this delivered as a new turn;
- `refineFirstMessage`: the idea, the chat copy, and the earlier card's Try it feedback;
- `designerFirstMessage` and `specFirstMessage`: the idea, plus `chatTranscript` for Refine and Mockup;
- Send back's feedback reader message, `Card.feedback` to the developer, and `Amendment.words` to the amender, the planner and Check's round line;
- keeper answers in your own words;
- a project chat's messages.

An answer to a question whose turn is still waiting goes through `canUseTool`, in `Hive.answer` and `ProjectChats`. The answer strings go back with their markers turned into "(with 2 images, in my next message)". Right after the waiter resolves, the hive calls `deliver()` with "The images with my answer to “<question>”:" and the markers, which joins the running turn. Chat about this through a waiter goes the same way.

That follow-up may run as a queued message with its own result. Two things guard that:

- **The build checks it first,** with one real turn: an answer with images to a question from a turn that ends in a report. The images must reach the session before it reports. If they don't, the build reports that as a blocking spec issue.
- **A report stands.** The runner keeps a report an earlier result of the turn brought when a later result brings none, as it already does for a message a hook blocked. So the follow-up's result can't turn a reported turn into a missing report.

The follow-up isn't in `lastMessage`. A Retry or a restart between the answer and its follow-up loses the images, and that's accepted.

### Chat copies

`insertIdea` copies a project chat's messages to the card's Ideas chat, for Make it an idea and for each card of Make it phases. Each copied text goes through `cloneInto(text, card)`, so every card owns its own files. The form's own idea text is claimed by the new card. When the chat holds images, the form says so: "The chat goes with the idea as a copy, and its 2 images with it." Make it phases says "…with each idea…".

### Role and docs

`roles/spec-writer.md` gets one rule. The person's images reach you as images, but they don't land on main, so put what matters in them into the spec in words, and never point at one. The build also updates:

- CONCEPT: Send back carries words, images or both, and a card carries its images;
- ARCHITECTURE: the `images/` module and the runner's expansion;
- `docs/architecture/data-model.md`: the `images` table;
- `docs/architecture/api.md`: the two routes;
- DESIGN-PRINCIPLES' Keys: paste and drop.

## Open questions

- **Q:** Does Claude Code pass image blocks from a streamed `SDKUserMessage` to the API unchanged? **Default:** yes, because the SDK's type says the content may hold image blocks. The build checks it first with one real turn. If it fails, the runner falls back to writing the image's path in the text, for the session to Read.
- **Q:** What about a session whose conversation, across its turns, passes the API's 100 images or its size limit per request? **Default:** no guard beyond the cap per message. The turn fails with the API's message and Retry. Twenty per message at most, and ten per box, make it unlikely.
- **Q:** Should an image an Edit drops from an idea be deleted at once? **Default:** no, it stays with the card. Deleting it would mean tracking references, and the cost is a few files.

## Alternatives considered

- **An `images` field on every body and row.** That's about ten fields, every composer of a session's message, and every future path to remember. Rejected: markers make "images go wherever their words go" true by construction.
- **Telling the session the file's path, for it to Read.** It costs a tool call, the session may not read it, and the brief asks that the session get the image itself. Kept only as the fallback in Open questions.
- **Uploading raw or multipart bodies.** That would open a hole in the guard's JSON-only rule.
- **Markdown image syntax in the box.** It shows syntax where you type, and it clashes with Markdown's rule that it never loads images.
- **Resizing on the server.** It needs an image library such as `sharp`, and the browser already decodes the image.
- **Reference-counted files shared by a chat and its copies.** A copy-on-write clone costs no disk on APFS, and an image keeps exactly one owner.
- **Turning every image over about 1 MiB into JPEG, or sending an image only with its own message.** The review offered these instead of the cap per message. The person chose the cap: screenshots keep their sharpness, and later roles still see the images.
- **Sending an answer that has images as a new message, or taking no images in answers.** The review offered these instead of the follow-up message. The person kept the follow-up, with a check at build time. Images in answers were their own choice in Refine.
- **Other paste rules.** Always adding the image, or letting any plain text win with a line saying so, were rejected. Adding the image unless the clipboard also holds both plain text and HTML keeps Finder and browser copies working and leaves a spreadsheet's copy as text.

## Implementation strategy

*Not part of the design — a starting point for whoever builds this.*

- **Multi-agent: the lead plus 2 chunks.** The lead builds `shared/src/images.ts`, `ImageStore` and its table, the two routes and `toUserContent` in the runner. Then it does the backend's entry points: claims, the answer follow-up, `cloneInto` in `insertIdea`, deletion, the `imagesAsWords` spots and `roles/spec-writer.md`. Once the routes and helpers exist, two chunks run in parallel: one builds `prepareImage`, `useImageTray`, `ImageTray` and `PhotoButton` and wires the nine boxes; the other builds `YourWords`, `ImageViewer` and the tokens, and puts them in every place your words show.
- **Opus 5.5 lead, Sonnet 5.5 for both frontend chunks.** The lead interprets the `(new)` marker and follow-up decisions. The chunks build against a settled helper API and the mockup's look, described here.
