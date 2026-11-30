import { useEffect, useRef, useState } from "react";
import { Header } from "../components/Header";
import { ForYouEntry } from "../components/ForYouEntry";
import { InProgressColumn } from "../components/InProgressColumn";
import { Comb, parseTime } from "../components/Comb";
import { useAnimation, useReducedMotion } from "../components/animation";
import { useForYou } from "../components/forYou";
import styles from "./ForYou.module.css";

const EMPTY_LINE = "Nothing is waiting for you. Everything is running on its own.";

export function ForYou() {
  const { items, loaded, error } = useForYou();
  const [animationOn] = useAnimation();
  const still = useReducedMotion();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const count = items.length;
  const empty = loaded && count === 0 && !error;

  // The comb (docs/specs/2026-11-30-empty-home-animation.md) fills the list while nothing waits for you. Each time it
  // should show again, a new one starts from an empty comb. When it should go, it leaves the flow at once, so an entry
  // or the error takes the top in the same frame, and fades out under it before it unmounts; under Reduce motion it
  // goes at once.
  const want = empty && animationOn;
  const [combId, setCombId] = useState(0);
  const [hasComb, setHasComb] = useState(false);
  const [wanted, setWanted] = useState(false);
  if (want !== wanted) {
    setWanted(want);
    if (want) {
      setCombId((id) => id + 1);
      setHasComb(true);
    } else if (still) {
      setHasComb(false);
    }
  }
  const leaving = hasComb && !want;
  const slot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!leaving) return;
    const leave = still || !slot.current ? 0 : parseTime(window.getComputedStyle(slot.current).getPropertyValue("--comb-leave"));
    const timer = setTimeout(() => setHasComb(false), leave);
    return () => clearTimeout(timer);
  }, [leaving, still]);

  return (
    <div className={styles.page}>
      <Header />
      <main className={styles.main}>
        <InProgressColumn />
        <div className={styles.list} data-comb={hasComb ? "" : undefined}>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          {empty ? <p className={styles.empty}>{EMPTY_LINE}</p> : null}
          {items.map((item) => (
            <ForYouEntry key={item.card.id} item={item} nowMs={nowMs} />
          ))}
          {hasComb ? (
            <div key={combId} ref={slot} className={styles.combSlot} data-leaving={leaving ? "" : undefined}>
              {/* While it leaves, a hidden copy of the line keeps the comb where it was, without measuring it. */}
              {leaving ? (
                <p className={`${styles.empty} ${styles.lineCopy}`} aria-hidden="true">
                  {EMPTY_LINE}
                </p>
              ) : null}
              <Comb still={still} leaving={leaving} />
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
