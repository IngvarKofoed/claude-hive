import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, matchPath, Outlet, useLocation, useParams, useSearchParams } from "react-router";
import { CardBand } from "../components/CardBand";
import { CardDockProvider } from "../components/cardDock";
import type { CardFrameContext, CardPage } from "../components/cardFrame";
import { cameFromForYou, useBackToHome } from "../components/fromForYou";
import { Header } from "../components/Header";
import { usePhone, useRevealFocusedField } from "../components/phone";
import { skippedLanes } from "../components/skippedLanes";
import { useCardLive } from "../components/useCardLive";
import { lookBackLanes } from "./Card";
import styles from "./CardFrame.module.css";

/**
 * Which of the card's four pages a pathname is. A card on another machine lives under `/on/<machine>/cards/…`
 * (docs/specs/2026-12-19-several-backends-in-one-page.md, Addresses): the machine's prefix is taken off first, so the
 * same patterns name the page in both forms.
 */
export function cardPageOf(pathname: string): CardPage {
  const own = pathname.replace(/^\/on\/[^/]+(?=\/)/, "");
  if (matchPath("/cards/:id/history/*", own)) return "history";
  if (matchPath("/cards/:id/sessions/*", own)) return "sessions";
  if (matchPath("/cards/:id/tokens", own)) return "tokens";
  return "lane";
}

/** What the hive answers for a card in the bin (docs/specs/2026-12-14-bin-for-deleted-cards.md). */
const IN_THE_BIN = "This card is in the bin.";

/**
 * The frame of a card's four pages: the header, the card's band and the page below it. It stays mounted while you move
 * between the lane view, History, Sessions and Tokens, so the card is read once, kept live once, and the band never
 * blinks (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md).
 *
 * On the phone the lane view is a shell as tall as the visible viewport, so it follows the keyboard: the header, a part
 * that scrolls (the band, which scrolls away, the tabs, which stick, and the panes), and the dock's slot at the bottom,
 * which the lane view fills (docs/specs/2026-12-02-mobile-portrait-version-from-your-phone.md, Card page).
 */
export function CardFrame() {
  const { id } = useParams();
  const { live, error, reload, gone } = useCardLive(id);
  const location = useLocation();
  const [params] = useSearchParams();
  // The matched child route names the page. useMatches would need a data router, and the app is on BrowserRouter.
  const page = cardPageOf(location.pathname);

  // "Opened from Home" is read from the location state when the frame mounts or its card changes, and kept while it
  // stays mounted, so the ☰ pages, their redirects and their links, which carry no state, don't lose it.
  const [memory, setMemory] = useState(() => ({ id, fromForYou: cameFromForYou(location.state) }));
  let fromForYou = memory.fromForYou;
  if (memory.id !== id) {
    fromForYou = cameFromForYou(location.state);
    setMemory({ id, fromForYou });
  }

  // Anything that isn't a lane the card has finished (its own lane, a later one, a skipped one, Done, a typo, or a lane
  // that stopped being past since the link was made) shows the card's current lane.
  const asked = params.get("lane");
  const viewing = live
    ? (lookBackLanes(live.detail.lane, skippedLanes(live.detail)).find((lane) => lane === asked) ?? null)
    : null;

  const rootRef = useRef<HTMLDivElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const phone = usePhone();
  // Kept as state: the lane view's portal and scroll follow re-render once the elements exist.
  const [dockSlot, setDockSlot] = useState<HTMLDivElement | null>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const sticky = page !== "lane";
  const loaded = live !== null;
  const stuck = useScrolled(sticky);
  // A field that takes the cursor in the lane view's scrolling middle comes into view above the keyboard
  // (docs/specs/2026-12-20-text-fields-in-a-question-stay-above-the.md).
  useRevealFocusedField(phone && page === "lane" ? scroller : null);

  // History's and Sessions' own sticky lists stick under the band, and Tokens' rounds scroll to below it: they offset by
  // its measured height, which changes as the band wraps.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const band = bandRef.current;
    if (!root || !band || !sticky) return;
    const write = (height: number) => root.style.setProperty("--card-band-height", `${height}px`);
    write(band.getBoundingClientRect().height);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1];
        write(entry?.borderBoxSize?.[0]?.blockSize ?? band.getBoundingClientRect().height);
      });
      observer.observe(band);
    }
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--card-band-height");
    };
  }, [sticky, loaded]);

  // Park from the band's ☰ goes back to Home as a lane action does, from any of the four pages
  // (docs/specs/2026-12-03-park-moves-into-the-card-s-menu.md, Back to Home).
  const backToHome = useBackToHome(live?.detail.id, fromForYou);

  const context: CardFrameContext | null = live ? { live, reload, gone, viewing, fromForYou } : null;

  return (
    <div ref={rootRef} className={styles.page} data-page={page}>
      <Header />
      <CardDockProvider value={{ slot: phone && page === "lane" ? dockSlot : null, scroller: phone ? scroller : null }}>
      <main ref={setScroller} className={styles.main}>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
            {error === IN_THE_BIN ? (
              <>
                {" "}
                <Link to="/bin">Open the bin</Link>
              </>
            ) : null}
          </p>
        ) : null}
        {!live && !error ? <p className={styles.loading}>Loading the card…</p> : null}
        {live && context ? (
          <>
            <div ref={bandRef} className={styles.band} data-sticky={sticky || undefined} data-stuck={(sticky && stuck) || undefined}>
              <CardBand
                detail={live.detail}
                gone={gone}
                reload={reload}
                onParked={backToHome}
                page={page}
                viewing={viewing}
                linkState={location.state}
              />
            </div>
            <Outlet context={context} />
          </>
        ) : null}
      </main>
      </CardDockProvider>
      {phone && page === "lane" ? <div ref={setDockSlot} className={styles.dockSlot} /> : null}
    </div>
  );
}

/** Whether the window is scrolled, followed only while `on`: the stuck band draws its line then. */
function useScrolled(on: boolean): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!on) {
      setScrolled(false);
      return;
    }
    const update = () => setScrolled(window.scrollY > 0);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [on]);
  return scrolled;
}
