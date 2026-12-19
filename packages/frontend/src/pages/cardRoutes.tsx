import { Route } from "react-router";
import { Card } from "./Card";
import { CardFrame } from "./CardFrame";
import { History } from "./History";
import { Ideas } from "./Ideas";
import { ProjectChat } from "./ProjectChat";
import { Sessions } from "./Sessions";
import { Tokens } from "./Tokens";

/**
 * A card's four pages under one frame, which draws the header and the card's band and stays mounted between them
 * (docs/specs/2026-12-01-card-s-top-band-kept-on-history-sessions.md). Its path is relative, so main.tsx mounts the
 * same tree at `/` and under `/on/:machine` (docs/specs/2026-12-19-several-backends-in-one-page.md, Addresses), and the
 * page tests mount it too.
 */
export const cardRoutes = (
  <Route path="cards/:id" element={<CardFrame />}>
    <Route index element={<Card />} />
    <Route path="history" element={<History />} />
    <Route path="history/:visitId" element={<History />} />
    <Route path="sessions" element={<Sessions />} />
    <Route path="sessions/:sessionId" element={<Sessions />} />
    <Route path="tokens" element={<Tokens />} />
  </Route>
);

/** A project's chat and Ideas pages, which belong to its machine like a card's: relative, mounted in both places. */
export const projectRoutes = (
  <>
    <Route path="projects/:projectId/chat" element={<ProjectChat />} />
    <Route path="projects/:projectId/chat/:chatId" element={<ProjectChat />} />
    <Route path="projects/:projectId/ideas" element={<Ideas />} />
  </>
);
