import { Link, NavLink } from "react-router";
import { APP_VERSION } from "@hive/shared";
import { useForYou } from "./forYou";
import { HeaderMenu } from "./HeaderMenu";
import { HiveMark } from "./HiveMark";
import { NewIdea } from "./NewIdea";
import { ProjectFilter } from "./ProjectFilter";
import { UsageMeter } from "./UsageMeter";
import styles from "./Header.module.css";

export function Header() {
  const { items } = useForYou();
  const waiting = items.length;
  return (
    <header className={styles.header}>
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
