# Address test passes on a Linux hive

The backend's address test now passes on a Linux hive as on a Mac, so Ship can land
cards from one: its no-`os` assertion expects the words of the host's own OS
("mac's" on Linux, "this Mac's" on macOS), picked from `process.platform`, rather
than always a Mac's.

## Detail
- The assertion still calls `AddressSet` with no `os`, so the fallback to `hostOs()`
  stays under test on both systems.
- Rejected passing `os` explicitly, and skipping the assertion on Linux: either leaves
  the fallback untested on Linux, the host that broke. Only the test changed;
  `AddressSet`, `hostOs()` and `machineWords` behave as `2026-12-19-linux-backend` says.
- Verified on Linux only: the Mac branch's expected line is the old one byte for byte,
  but wasn't run on a Mac in this build.
