import { useEffect, useRef, useState } from "react";
import { AddProjectLink } from "../components/AddProjectLink";
import { Header } from "../components/Header";
import { ForYouEntry } from "../components/ForYouEntry";
import { ForYouChatEntry } from "../components/ForYouChatEntry";
import { InProgressColumn } from "../components/InProgressColumn";
import { Comb, parseTime } from "../components/Comb";
import { useAnimation, useReducedMotion } from "../components/animation";
import { BackendScope } from "../components/backendScope";
import { useForYou } from "../components/forYou";
import { useProjectFilter } from "../components/projectFilterContext";
import styles from "./ForYou.module.css";

export function ForYou() {
  const { count, entries, loaded, error } = useForYou();
  // With nothing waiting Home says nothing, except with no projects at all: then it says how to add the first one,
  // since the hive opens here.
  const { loaded: projectsLoaded, projects } = useProjectFilter();
  const noProjects = projectsLoaded && projects.length === 0;
  const [choice] = useAnimation();
  const still = useReducedMotion();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Cards and waiting chats alike: a Home whose only entry is a chat isn't empty.
  const empty = loaded && count === 0 && !error;

  // The comb (docs/specs/2026-11-30-empty-home-animation.md, docs/specs/2026-12-01-home-s-comb-as-a-quiet-backdrop.md,
  // docs/specs/2026-12-01-animation-off-when-nothing-waits-always.md) is Home's backdrop while nothing waits for you,
  // or all the time under Always: a box fixed to the window under all of Home's content, taking no space and no
  // pointer events. Clicks on bare background reach it from <main>. The header is clear over it only while Home is
  // empty, and fills back in while entries or the error are listed, so under Always it follows the list while the one
  // comb carries on. Each time the comb should show again, a new one starts from an empty comb. When it should go, an
  // entry or the error takes the top in the same frame, since the comb never held the list's space, and the comb fades
  // out under it while the header fills back in, then unmounts; under Reduce motion it goes at once.
  const want = choice === "always" || (choice === "empty" && empty);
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
      <Header clear={hasComb && !leaving && empty} />
      <main ref={mainRef} className={styles.main}>
        <InProgressColumn />
        <div className={styles.list}>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          {empty && noProjects ? (
            <p className={styles.noProjects}>
              No projects yet. Add a git repository with <AddProjectLink /> to start.
            </p>
          ) : null}
          {entries.map((entry) =>
            // Each entry sits in its backend's scope, so its buttons and links go there and grey while it's unreachable.
            entry.kind === "card" ? (
              <BackendScope key={entry.item.card.id} backend={entry.backend} rows>
                <ForYouEntry item={entry.item} nowMs={nowMs} />
              </BackendScope>
            ) : (
              <BackendScope key={`chat:${entry.chat.chat.id}`} backend={entry.backend} rows>
                <ForYouChatEntry chat={entry.chat} nowMs={nowMs} />
              </BackendScope>
            ),
          )}
        </div>
      </main>
    </div>
  );
}
