import { Link } from "react-router";
import { LANES, stillWaits, type ChainEntry, type WaitLink } from "@hive/shared";
import { chainItems } from "./deleteText";
import { Chip } from "./ui/Chip";
import styles from "./WaitsForLine.module.css";
import { useBackend } from "./backendScope";

interface Props {
  link: WaitLink;
  /** The card page after Start: "Waited for <title>", with ✓ on main or the card's lane. */
  waited?: boolean;
}

const laneName = (lane: string) => LANES.find((l) => l.id === lane)?.name ?? lane;

/**
 * What an idea waits for, or waited for (docs/specs/2026-12-01-ideas-that-wait-for-another-card-and-pha.md, Where a
 * waiting idea shows it): shared by the tile, the Ideas page and the card page. The title links to the card. A deleted
 * card means one that landed, so a ready idea says so without a title; an idea that has started says nothing then.
 */
export function WaitsForLine({ link, waited = false }: Props) {
  const { path } = useBackend();
  const title = link.title === null ? null : <Link to={path(`/cards/${link.id}`)}>{link.title}</Link>;
  if (waited) {
    if (title === null) return null;
    return (
      <p className={styles.line}>
        Waited for {title}{" "}
        {link.lane === "done" ? <span className={styles.ready}>✓ on main</span> : link.lane ? <Chip>{laneName(link.lane)}</Chip> : null}
      </p>
    );
  }
  if (stillWaits(link)) {
    return (
      <p className={styles.line}>
        Waits for {title} {link.lane ? <Chip>{laneName(link.lane)}</Chip> : null}
      </p>
    );
  }
  return (
    <p className={styles.line} data-ready>
      {title === null ? (
        <span className={styles.ready}>✓ The card it waited for is on main</span>
      ) : (
        <span className={styles.ready}>✓ {title} is on main</span>
      )}
    </p>
  );
}

/** The ideas a Delete question names: they go to the bin with the card. */
export function ChainList({ chain }: { chain: readonly ChainEntry[] }) {
  if (chain.length === 0) return null;
  return (
    <ul className={styles.chain} aria-label="Ideas that go to the bin too">
      {chainItems(chain).map((item, i) => (
        <li key={chain[i]?.id ?? item}>{item}</li>
      ))}
    </ul>
  );
}
