import { useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router";
import { APP_VERSION } from "@hive/shared";
import { ownBackend } from "../api/backend";
import { BackendLine } from "./BackendLine";
import { BackendScope } from "./backendScope";
import { useForYou } from "./forYou";
import { HeaderMenu } from "./HeaderMenu";
import { HiveMark } from "./HiveMark";
import { MachineLoad } from "./MachineLoad";
import { NewIdea } from "./NewIdea";
import { OfflineIcon } from "./OfflineIcon";
import { usePhone } from "./phone";
import { ProjectFilter } from "./ProjectFilter";
import { setThemeColorToken } from "./theme";
import { UsageMeter } from "./UsageMeter";
import styles from "./Header.module.css";

/**
 * The header on every page. Home gives it `clear` while its comb shows behind it and nothing waits for you
 * (docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md, docs/specs/2026-12-01-animation-off-when-nothing-waits-always.md):
 * with no fill and no bottom line, filling back in as the comb fades out, or as an entry arrives while the comb
 * carries on under Always. Every other page gives it nothing, and it renders no data-clear.
 *
 * The top hive's machine load, CPU over memory, sits right of the usage meter in both layouts, before New idea on the Mac and
 * before the offline icon on the phone (docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md).
 *
 * On the phone it holds the mark, the usage meter, Home with its count, New idea as a + and ☰; the Board, the Projects
 * filter and the version move into ☰'s sheet (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md). The
 * meter takes the name's place there, session over week with their countdowns, and the link to Home shows the mark
 * alone, still named "Claude Hive". While the plan's limit holds, the meter's spot is two short red lines that open ☰'s
 * sheet, where the full line and Retry all are, so the header holds the sheet's open state. This revisits the phone
 * header of docs/changelog/2026-12-02-mobile-portrait-version.md, which had moved the meter into ☰
 * (docs/specs/2026-12-06-usage-on-the-phone.md).
 * iOS draws the status bar above it in theme-color's color. While Home's header is clear on the phone, it points the
 * theme-color at `--color-page`, so the band meets the comb with no seam, and back at `--color-surface` otherwise and
 * when it unmounts (docs/specs/2026-12-07-iphone-app-s-status-bar-like-cat-door-s.md).
 *
 * BackendLine's rows, one per backend that runs another version or is updating, sit under the bar, inside the
 * measured element. Backends that can't be reached are one grey offline icon in the bar instead, OfflineIcon,
 * which adds no height (docs/specs/2026-12-21-quieter-can-t-reach-line.md). Beyond those the header names no machine
 * (docs/specs/2026-12-19-several-backends-in-one-page.md).
 *
 * On the phone it's pinned at the top of every page, solid, since iOS 26 and later take the top's color from an element
 * pinned to the top edge (docs/specs/2026-12-07-pin-the-iphone-header-to-the-top-as-cat.md). It measures its own height
 * as `--header-height` on `<html>`, at every width, for the comb's offset on Home and the root's scroll padding, which
 * only the phone's rules read. When pages swap, the old header's cleanup runs before the new header's layout effect in
 * the same commit, so the value is handed over with no frame missing it.
 */
export function Header({ clear }: { clear?: boolean } = {}) {
  const { count } = useForYou();
  const phone = usePhone();
  const waiting = count;
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  // Before paint, so the band changes in the frame the header does.
  useLayoutEffect(() => {
    setThemeColorToken(phone && clear === true ? "--color-page" : "--color-surface");
    return () => setThemeColorToken("--color-surface");
  }, [phone, clear]);
  // Its height, which the stacked meter and the limit's two lines decide, for the phone's comb offset and scroll padding.
  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const root = document.documentElement;
    const write = (height: number) => root.style.setProperty("--header-height", `${height}px`);
    write(header.getBoundingClientRect().height);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1];
        write(entry?.borderBoxSize?.[0]?.blockSize ?? header.getBoundingClientRect().height);
      });
      observer.observe(header);
    }
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--header-height");
    };
  }, []);
  // The header belongs to the page, not to the machine of the card, chat or Ideas page under it: New idea, Add project
  // and the rest read the page's own backend (docs/specs/2026-12-19-several-backends-in-one-page.md, The backend scope).
  return (
    <BackendScope backend={ownBackend()}>
    <header ref={headerRef} className={styles.header} data-clear={clear === undefined ? undefined : String(clear)}>
      <div className={styles.bar}>
        <Link to="/" className={styles.name} aria-label={phone ? "Claude Hive" : undefined}>
          <HiveMark />
          {phone ? null : <span>Claude Hive</span>}
        </Link>
        {phone ? (
          <>
            <UsageMeter layout="stacked" onOpenMenu={() => setMenuOpen(true)} />
            <MachineLoad />
            <OfflineIcon />
          </>
        ) : null}
        <nav aria-label="Main" className={styles.nav}>
          <NavLink
            to="/"
            end
            className={styles.link}
            aria-label={waiting > 0 ? `Home, ${waiting} waiting` : undefined}
          >
            Home
            {waiting > 0 ? <span className={styles.pill}>{waiting}</span> : null}
          </NavLink>
          {phone ? null : (
            <NavLink to="/board" className={styles.link}>
              Board
            </NavLink>
          )}
        </nav>
        {phone ? null : (
          <>
            <ProjectFilter />
            <span className={styles.version}>{APP_VERSION}</span>
            <OfflineIcon />
            <UsageMeter />
            <MachineLoad />
          </>
        )}
        <NewIdea />
        <HeaderMenu open={menuOpen} onOpenChange={setMenuOpen} />
      </div>
      <BackendLine />
    </header>
    </BackendScope>
  );
}
