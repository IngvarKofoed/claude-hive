# Pasted images reach sessions with a path, and the original when the page shrank them

Every image a session gets now comes with a line giving its path under `~/.claude-hive/images/`, with its extension.
When the page shrank an image, the unshrunk original (up to 30 MB) is kept and the line points at it. Roles treat an
image meant for the repo as an asset: the spec names its place and hive path, and the developer copies it in. Builds on
`2026-12-14-pasted-images`.

## Detail
- Rejected: a symlink with the extension beside the extensionless file (two names for one file, a link for the sweep
  to track); a second upload request for the original (two requests to match up on failure); a 10 MB cap on originals
  (not needed once originals are deleted at landing, so the brief's 30 MB stands); a tray toggle or tray line to mark
  an asset (roles judge it from the person's words and ask).
- HEIC and TIFF originals aren't kept: not one of the four types the hive takes. Such an image, and one over 30 MB,
  says in its line that it's a shrunk copy; roles then ask for the image as an attached file.
- The extension rename of existing files runs at the startup sweep. A file that couldn't be renamed is read by its
  legacy extensionless name, gets no path line, and the next startup tries again.
- Originals are deleted when the card lands (Ship's cleanup, a failure only logged), and the row is marked `shrunk`.
  Only cards in progress carry them.
