import { Link, NavLink } from "react-router";
import { APP_VERSION } from "@hive/shared";
import { useForYou } from "./forYou";
import { HeaderMenu } from "./HeaderMenu";
import { HiveMark } from "./HiveMark";
import { NewIdea } from "./NewIdea";
import { ProjectFilter } from "./ProjectFilter";
import { UsageMeter } from "./UsageMeter";
import styles from "./Header.module.css";

/**
 * The header on every page. Home gives it `clear` while its comb shows behind it and nothing waits for you
 * (docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md, docs/specs/2026-12-01-animation-off-when-nothing-waits-always.md):
 * with no fill and no bottom line, filling back in as the comb fades out, or as an entry arrives while the comb
 * carries on under Always. Every other page gives it nothing, and it renders no data-clear.
 */
export function Header({ clear }: { clear?: boolean } = {}) {
  const { items } = useForYou();
  const waiting = items.length;
  return (
    <header className={styles.header} data-clear={clear === undefined ? undefined : String(clear)}>
      <Link to="/" className={styles.name}>
        <HiveMark />
        <span>Claude Hive</span>
      </Link>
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
        <NavLink to="/board" className={styles.link}>
          Board
        </NavLink>
      </nav>
      <ProjectFilter />
      <span className={styles.version}>{APP_VERSION}</span>
      <UsageMeter />
      <NewIdea />
      <HeaderMenu />
    </header>
  );
}
