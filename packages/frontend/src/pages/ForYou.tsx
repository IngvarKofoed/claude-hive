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

  // The comb (docs/specs/2026-11-30-empty-home-animation.md, docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md)
  // is Home's backdrop while nothing waits for you: a box fixed to the window under all of Home's content, taking no
  // space and no pointer events, with the header clear over it. Clicks on bare background reach it from <main>. Each
  // time it should show again, a new one starts from an empty comb. When it should go, an entry or the error takes the
  // top in the same frame, since the comb never held the list's space, and the comb fades out under it while the
  // header fills back in, then unmounts; under Reduce motion it goes at once.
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
  const box = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!leaving) return;
    const leave = still || !box.current ? 0 : parseTime(window.getComputedStyle(box.current).getPropertyValue("--comb-leave"));
    const timer = setTimeout(() => setHasComb(false), leave);
    return () => clearTimeout(timer);
  }, [leaving, still]);

  return (
    <div className={styles.page}>
      {hasComb ? (
        <div key={combId} ref={box} className={styles.combBox} data-leaving={leaving ? "" : undefined}>
          <Comb still={still} leaving={leaving} clicksFrom={mainRef} />
        </div>
      ) : null}
      <Header clear={hasComb && !leaving} />
      <main ref={mainRef} className={styles.main}>
        <InProgressColumn />
        <div className={styles.list}>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          {empty ? <p className={styles.empty}>{EMPTY_LINE}</p> : null}
          {items.map((item) => (
            <ForYouEntry key={item.card.id} item={item} nowMs={nowMs} />
          ))}
        </div>
      </main>
    </div>
  );
}
