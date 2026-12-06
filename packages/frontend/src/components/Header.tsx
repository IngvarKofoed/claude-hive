import { useRef, useState } from "react";
import { Link, NavLink } from "react-router";
import { APP_VERSION } from "@hive/shared";
import { useForYou } from "./forYou";
import { HeaderMenu } from "./HeaderMenu";
import { HiveMark } from "./HiveMark";
import { NewIdea } from "./NewIdea";
import { usePhone } from "./phone";
import { ProjectFilter } from "./ProjectFilter";
import { StatusBarStrip } from "./StatusBarStrip";
import { UsageMeter } from "./UsageMeter";
import styles from "./Header.module.css";

/**
 * The header on every page. Home gives it `clear` while its comb shows behind it and nothing waits for you
 * (docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md, docs/specs/2026-12-01-animation-off-when-nothing-waits-always.md):
 * with no fill and no bottom line, filling back in as the comb fades out, or as an entry arrives while the comb
 * carries on under Always. Every other page gives it nothing, and it renders no data-clear.
 *
 * On the phone it holds the mark, the usage meter, Home with its count, New idea as a + and ☰; the Board, the Projects
 * filter and the version move into ☰'s sheet (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md). The
 * meter takes the name's place there, session over week with their countdowns, and the link to Home shows the mark
 * alone, still named "Claude Hive". While the plan's limit holds, the meter's spot is two short red lines that open ☰'s
 * sheet, where the full line and Retry all are, so the header holds the sheet's open state. This revisits the phone
 * header of docs/changelog/2026-12-02-mobile-portrait-version.md, which had moved the meter into ☰
 * (docs/specs/2026-12-06-usage-on-the-phone.md).
 * There it pads its top by the status bar's inset, and once it has scrolled off the status bar a strip in its color
 * takes its place, except while it's clear (docs/specs/2026-12-04-iphone-header-under-the-status-bar-forms.md).
 */
export function Header({ clear }: { clear?: boolean } = {}) {
  const { items } = useForYou();
  const phone = usePhone();
  const waiting = items.length;
  const headerRef = useRef<HTMLElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <header ref={headerRef} className={styles.header} data-clear={clear === undefined ? undefined : String(clear)}>
      {phone && clear !== true ? <StatusBarStrip header={headerRef} /> : null}
      <Link to="/" className={styles.name} aria-label={phone ? "Claude Hive" : undefined}>
        <HiveMark />
        {phone ? null : <span>Claude Hive</span>}
      </Link>
      {phone ? <UsageMeter layout="stacked" onOpenMenu={() => setMenuOpen(true)} /> : null}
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
          <UsageMeter />
        </>
      )}
      <NewIdea />
      <HeaderMenu open={menuOpen} onOpenChange={setMenuOpen} />
    </header>
  );
}
