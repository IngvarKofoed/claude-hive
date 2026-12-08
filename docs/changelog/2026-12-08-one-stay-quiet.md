# One Stay quiet for the Mac and the iPhone

The hive in front on either device now holds back both devices' notifications, under one Stay quiet switch in a panel
of its own, right after Your iPhone. The Mac's page counts only while you've used the Mac within the panel's minutes (3
to start) and it isn't locked, so a Mac left on in an empty room can't silence the phone in your pocket.

## Detail

- **Reverses `2026-12-03-iphone-app-notifications`,** where each device counted only for itself: the Mac's page never
  held the iPhone back, and a device never silenced the Mac. Both gates now ask `Presence.whereInFront` at the step
  where each read its own switch, after the project's switch.
- **The lock flag is always read,** from `ioreg -n Root -d 1` (`IOConsoleLocked`, or `CGSSessionScreenIsLocked` on the
  console user's entry), beside the idle time from `ioreg -c IOHIDSystem` (`HIDIdleTime`). Rejected: locking a real Mac
  first to see whether the browser hides the page, and reading the lock only if it doesn't. A hands-off build can't
  lock the Mac and watch a browser, and the answer may differ between Chrome and Safari.
- **A failed read counts the Mac as away:** ioreg failing, timing out (2 s), output with no `HIDIdleTime` or no root,
  or a hive off macOS. A notification you get twice beats one you never get. The read is made only while a Mac tab says
  it's in front, and kept 1 s, so both channels of one wait decide alike.
- **The installed app holds back the Mac for 35 s after its last report** (`CROSS_DEVICE_FRESH_MS`), the iPhone itself
  for 60 s, as before. A phone put away whose "hidden" report got lost silences the Mac for at most 35 s. Rejected:
  60 s for both, and sending a held-back wait once the other device stops counting, which would undo "never sent later".
- **The old switches' values are dropped,** not carried over: Stay quiet starts on, at 3 minutes, like any setting with
  no row. An old row's `quietInFront` is no longer read and goes at the row's next save; a patch of it is refused.
- **Rejected:** the page measuring its own idle time (it can't see a lock or input outside the page), and a native
  module or Swift helper for the same two answers ioreg gives with no build step.
- **Not verified:** a real lock while a wait arrives, a real iPhone's app in front, and a real wait reaching the gates of
  a running hive, which needs a Claude session; the build can't drive them. The gates' log lines are checked with a fake
  read. The real ioreg read was checked on this Mac, unlocked (about 15 ms), and the panel in a browser at Mac and phone
  widths. Try it checks the rest first.
