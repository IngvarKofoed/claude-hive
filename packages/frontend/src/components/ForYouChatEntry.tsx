import { Link } from "react-router";
import type { ForYouChat } from "@hive/shared";
import { BACKENDS } from "../api/backend";
import { ago } from "./ago";
import { useBackend } from "./backendScope";
import { Chip } from "./ui/Chip";
import { ProjectMark } from "./ui/ProjectMark";
import styles from "./ForYouEntry.module.css";

/** The labels of a question's options, then the way out every question has. */
export function optionsLine(labels: string[]): string {
  return [...labels, "or your own words"].join(" · ");
}

/**
 * A project chat that waits for your answer, as Home shows it (docs/specs/2026-12-23-waiting-project-chats-on-home-and-
 * in-the.md, The entry): its questions read only, and one link to the chat, where you answer.
 */
export function ForYouChatEntry({ chat, nowMs }: { chat: ForYouChat; nowMs: number }) {
  const { backend, path, machine } = useBackend();
  const chatPath = path(`/projects/${chat.chat.projectId}/chat/${chat.chat.id}`);
  return (
    <article className={styles.entry} data-kind="chat-question" data-project-color={chat.projectColor}>
      <div className={styles.top}>
        <span className={styles.tag}>Chat · question</span>
        <span className={styles.title}>
          {chat.projectIcon ? (
            <ProjectMark color={chat.projectColor} icon={chat.projectIcon} size="sm" className={styles.projectIcon} />
          ) : null}
          {chat.projectName}
          {BACKENDS.length > 1 && backend.label ? (
            <>
              {" "}
              <span className={styles.machine}>{machine}</span>
            </>
          ) : null}{" "}
          ·{" "}
          <Link to={chatPath} className={styles.titleLink}>
            {chat.chat.title}
          </Link>
        </span>
        <span className={styles.ago}>{ago(chat.since, nowMs)}</span>
      </div>
      <section className={styles.question} aria-label="The chat's question">
        {chat.pending.questions.map((q, i) => (
          <div key={i} className={styles.questionItem}>
            <div className={styles.questionHead}>
              {q.header ? <Chip>{q.header}</Chip> : null}
              <span className={styles.questionText}>{q.question}</span>
            </div>
            <p className={styles.questionOptions}>{optionsLine(q.options.map((o) => o.label))}</p>
          </div>
        ))}
      </section>
      <div className={styles.actions}>
        <Link to={chatPath} className={styles.link}>
          Open the chat
        </Link>
      </div>
    </article>
  );
}
