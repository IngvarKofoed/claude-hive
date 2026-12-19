import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { waitingChain, type BinEntry, type CardSummary, ProjectIdea, ProjectSummary } from "@hive/shared";
import { useBackend } from "../components/backendScope";
import { useHiveEvents, useStreamOpen } from "../api/events";
import { BinnedLine, useBinnedLine } from "../components/BinnedLine";
import { AddIdea } from "../components/AddIdea";
import { Header } from "../components/Header";
import { IdeaItem, type IdeaMode } from "../components/IdeaItem";
import { ProjectMark } from "../components/ui/ProjectMark";
import styles from "./Ideas.module.css";

/**
 * A project's ideas (docs/specs/2026-11-30-chat-and-ideas-on-home-s-project-heading.md): the route's list, with Start,
 * Edit and Delete in place and the Board's Add an idea field. It doesn't follow the Projects filter, so a hidden
 * project's page works too.
 */
export function Ideas() {
  const { api, path } = useBackend();
  const { projectId = "" } = useParams();
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [ideas, setIdeas] = useState<ProjectIdea[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ cardId: string; mode: IdeaMode } | null>(null);
  const [started, setStarted] = useState<CardSummary | null>(null);
  const binned = useBinnedLine();
  // A load that a newer one overtook is dropped, whichever way it ends.
  const counter = useRef(0);
  const ideasRef = useRef(ideas);
  ideasRef.current = ideas;

  const load = useCallback(async () => {
    const mine = ++counter.current;
    try {
      const result = await api.projectIdeas(projectId);
      if (mine !== counter.current) return;
      setProject(result.project);
      setIdeas(result.ideas);
      setError(null);
    } catch (err) {
      if (mine !== counter.current) return;
      setError(err instanceof Error ? err.message : "Could not load the ideas.");
    }
    setLoaded(true);
  }, [projectId, api]);

  // Another project's page starts empty; this one loads when it mounts.
  useEffect(() => {
    setProject(null);
    setIdeas([]);
    setLoaded(false);
    setError(null);
    setOpen(null);
    setStarted(null);
    void load();
  }, [load]);

  // Whatever changed while the stream was down.
  useStreamOpen(() => void load());

  useHiveEvents((event) => {
    const listed = (cardId: string) => ideasRef.current.some((idea) => idea.card.id === cardId);
    if (event.type === "card.updated") {
      if (event.card.projectId === projectId && (event.card.lane === "ideas" || listed(event.card.id))) void load();
    } else if (event.type === "card.deleted") {
      if (listed(event.cardId)) {
        setIdeas((prev) => prev.filter((idea) => idea.card.id !== event.cardId));
        void load();
      }
    } else if (event.type === "projectChat.deleted") {
      if (ideasRef.current.some((idea) => idea.fromChat?.id === event.chatId)) void load();
    } else if (event.type === "project.updated") {
      if (event.project.id === projectId) void load();
    } else if (event.type === "project.deleted") {
      if (event.projectId === projectId) void load();
    }
  });

  const setMode = (cardId: string, mode: IdeaMode) => setOpen(mode === "view" ? null : { cardId, mode });
  const afterStart = (card: CardSummary) => {
    setStarted(card);
    setIdeas((prev) => prev.filter((idea) => idea.card.id !== card.id));
    void load();
  };
  const afterDelete = (cardId: string, entry: BinEntry) => {
    setIdeas((prev) => prev.filter((idea) => idea.card.id !== cardId));
    binned.show(entry);
    void load();
  };

  return (
    <>
      <Header />
      <main className={styles.main}>
        <div className={styles.head}>
          {project ? (
            <p className={styles.project} data-project-color={project.color}>
              <ProjectMark color={project.color} icon={project.icon} size="sm" className={project.icon ? undefined : styles.dot} />
              {project.name}
            </p>
          ) : null}
          <div className={styles.titleLine}>
            <h1 className={styles.title}>Ideas</h1>
            {ideas.length > 0 ? <span className={styles.count}>{ideas.length}</span> : null}
          </div>
        </div>
        {project ? <AddIdea project={project} /> : null}
        {started ? (
          <p className={styles.started} role="status">
            “{started.title}” is in Refine now. <Link to={path(`/cards/${started.id}`)}>Open the card</Link>
          </p>
        ) : null}
        {binned.entry && binned.entry.card.projectId === projectId ? <BinnedLine entry={binned.entry} onClose={binned.close} /> : null}
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : loaded && project ? (
          ideas.length === 0 ? (
            <p className={styles.empty}>No ideas yet.</p>
          ) : (
            <ul className={styles.list}>
              {ideas.map((idea) => (
                <IdeaItem
                  key={idea.card.id}
                  idea={idea}
                  project={project}
                  mode={open?.cardId === idea.card.id ? open.mode : "view"}
                  onMode={(mode) => setMode(idea.card.id, mode)}
                  onStarted={afterStart}
                  onDeleted={afterDelete}
                  chain={waitingChain(idea.card.id, ideas.map((i) => i.card))}
                />
              ))}
            </ul>
          )
        ) : null}
      </main>
    </>
  );
}
