import { Route } from "react-router";
import { Card } from "./Card";
import { CardFrame } from "./CardFrame";
import { History } from "./History";
import { Sessions } from "./Sessions";
import { Tokens } from "./Tokens";

/**
 * A card's four pages under one frame, which draws the header and the card's band and stays mounted between them
 * (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md). main.tsx mounts this tree inside its <Routes>,
 * and the page tests mount the same one.
 */
export const cardRoutes = (
  <Route path="/cards/:id" element={<CardFrame />}>
    <Route index element={<Card />} />
    <Route path="history" element={<History />} />
    <Route path="history/:visitId" element={<History />} />
    <Route path="sessions" element={<Sessions />} />
    <Route path="sessions/:sessionId" element={<Sessions />} />
    <Route path="tokens" element={<Tokens />} />
  </Route>
);
