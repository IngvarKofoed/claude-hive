# No offline icon in the header

The header shows nothing for a hive that can't be reached, at every width. The grey offline icon and its
`role="status"` region are gone.

## Detail
- Revisits `2026-12-21-offline-chip-in-the-header` and `2026-12-21-one-offline-icon`. The rule that a down machine
  stays visible in the header is dropped.
- On the phone a down hive now shows only on the Board and in Settings → Hives: Home's In progress column is hidden on a
  narrow window, and Home's count is short with no word why. That is accepted.
- The `role="status"` announcement of a hive going down went with the icon, and nothing replaces it.
