# Pasted images in ideas and chats

You can paste or drop an image into every box where you write to the hive, and pick one from Photos on the iPhone.
The session that gets your words gets the image itself, and so does every later role that gets those words. Your words
carry each image as a `[[image:<uuid>]]` line, so every path that carries words carries their images; only the session
runner turns a marker into the image. Images live beside `hive.db`, owned by their card or chat, and never land on main.

## Detail
- **Live check 1, Claude Code 2.1.332 / SDK 0.3.332, 2026-12-14:** one `SdkRunner` turn on Haiku whose message carried a
  generated 64 × 64 solid green PNG as a base64 image block, with an `outputFormat` asking its colour, reported
  `{"colour":"Green"}`. A streamed `SDKUserMessage` passes image blocks to the API unchanged, so the spec's fallback
  (writing the file's path for the session to Read) wasn't built.
- **Live check 2, same day:** a turn with an `outputFormat` that asked one `AskUserQuestion`, answered through
  `canUseTool` with "(with an image, in my next message)" while the follow-up ("The images with my answer to …" and a
  blue PNG's marker) was pushed into the turn at once, as `Hive.answer` does it, reported `{"colour":"blue"}` on Haiku
  and on Sonnet. The follow-up reaches the session before its report, so the answer's images aren't a blocking issue.
  The runner also keeps an earlier result's report when a later result (a queued follow-up's) brings none.
- **Accepted gap:** the follow-up isn't in `lastMessage`, so a Retry or restart between an answer and its follow-up
  loses the answer's images. The answer's words still arrive.
- **An image an idea's Edit drops stays with the card** until the card is deleted: dropping it at once would mean
  counting references across the idea, its chats and copies. A few files per card.
- **No thumbnails on the Sessions page.** Its feed keeps showing an image block as `[image]`, from the transcript.
- **Chat about this's follow-up says "The images with my message about “<question>”:"**, not "answer": the question
  closed unanswered. A sendMessage that answers every question of a review's question with the same words sends each
  image once.
- **The hive's own notes quote your words with "(image)" for each marker:** "Amendment 1, from your Try it feedback: …"
  and "Sent back from Try it: …". Their images show in Try it's rounds and the amendment, under your words.
- **The marker accepts only a uuid**, so `[[image:../hive.db]]` stays words, and `GET /api/images/:id` answers 404 for
  anything else before it touches the disk.
- **A body over its parser's limit now answers 413** with "That's more than the hive takes in one request.", where it
  used to be the hive's 500; only `POST /api/images` takes 6 MB.
- **Paste rule:** the clipboard's images are added unless it also holds both `text/plain` and `text/html` (a
  spreadsheet's or Word's copy), when the text pastes as usual. A Finder copy (a file name beside the file) and a
  browser's copy (HTML beside the image) add the image.
- **Checked by hand in Chrome, on a throwaway repo, with the worktree's hive on its own port:** a New idea with a
  pasted sketch, Add & start, and the product owner's brief described the sketch (a green "Say hello" button, a yellow
  star). A pasted screenshot sent with no words while its questions waited became a bubble holding only the thumbnail,
  and the reply read the screenshot's words: this went through Chat about this's placeholder and follow-up on a real
  Opus turn. A dropped PDF gave the red line and added nothing. The viewer stepped "1 of 2" with ›, ‹ and ArrowRight,
  and Esc closed it. Deleting a card made its images answer 404 with their files gone, and a deleted chat's image went
  while the card's copy stayed.
- **What verification didn't cover:** the iPhone's photo button and a paste on iOS were checked only in jsdom
  (`useTouch()` mocked), not on a device; HEIC to JPEG only with a stubbed canvas; Send back's `[image]` on the
  developer's Sessions page only in tests (the feed's `promptText`, and the developer's message carrying the marker),
  not on a card built end to end. The paste and drop were synthetic events with a real `DataTransfer`, not the system
  clipboard.
