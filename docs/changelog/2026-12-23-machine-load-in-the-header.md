# Machine load of the top hive in the header

The header shows the whole machine's CPU and memory in use, `CPU 42%` over `Mem 71%`, right of the usage meter (between
it and Home on the phone), for the same hive the meter shows. It turns grey on its last numbers while the read fails or
the hive can't be reached. The phone's stacked meter got about 10% smaller to make room.

## Detail
- **A poll, not an SSE event:** the page reads `GET /api/load` from the top hive alone, every 5 s, only while the tab is
  visible and, in the Mac app, while its window is shown (`hiveDesktop.onWindowShown`, on `hive:window-shown`). An
  event would have had every backend sample all the time and sent every hive's numbers to every page to show one.
  It's the one thing the page polls.
- **The backend's sampler is lazy:** `load/` starts on the first request and stops 30 s after the last, dropping its
  sample so a restart never answers old numbers. Requests never wait for a tick; two pages share one sampler.
- **Memory in use is what the OS can't hand back:** Linux `1 − MemAvailable/MemTotal`; macOS `1 − (free + inactive
  pages)/total` from `/usr/bin/vm_stat` (2 s timeout) and `os.totalmem()`. Rejected `os.freemem()`: on macOS it leaves
  out inactive pages and reads near 100%.
- **CPU doesn't count iowait** as busy on Linux: `os.cpus()` doesn't report it, so idle is idle as htop's bar shows it.
- **A hive without the route (a 404) hides the readout** rather than showing it grey with "update this hive": the
  version line under the header already says that hive is behind. It's asked again every minute, since another
  machine updated from Settings → Hives doesn't reload the page.
- **A Mac app built before `onWindowShown`** loads the new page with its old preload: the page checks the method is
  there and otherwise counts the window as shown, instead of throwing and blanking the window.
- **The phone shows no reason:** the grey state's reason and the machine's name live only in the tooltip and spoken
  label, the one hover-only exception DESIGN-PRINCIPLES records. Rejected a tap that opens them in ☰'s sheet.
- At 390 pt the meter clips its countdown column; accepted, the countdowns are in ☰'s sheet.
