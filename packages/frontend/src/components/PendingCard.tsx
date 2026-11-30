import { useId, useState } from "react";
import { canChatAbout, type AnswerBody, type PendingItem } from "@hive/shared";
import { api } from "../api/client";
import { buildAnswers, isComplete, togglePick, type QuestionInput } from "./answers";
import { IssueParts, IssueWriteUp } from "./IssueParts";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { Markdown, markdownToPlain } from "./ui/Markdown";
import { TextBox } from "./ui/TextBox";
import styles from "./PendingCard.module.css";

type QuestionItem = Extract<PendingItem, { kind: "question" }>;
type PermissionItem = Extract<PendingItem, { kind: "permission" }>;

/** Where an answer goes. A card's questions go to For you's endpoint; a project chat sends its own. */
export type AnswerFn = (itemId: string, body: AnswerBody) => Promise<unknown>;

interface CardProps<T> {
  item: T;
  onError: (message: string) => void;
  answer: AnswerFn;
}

function QuestionCard({ item, onError, answer: sendAnswer }: CardProps<QuestionItem>) {
  const [input, setInput] = useState<QuestionInput>({ picks: {}, free: {} });
  const [sending, setSending] = useState(false);
  const [chatting, setChatting] = useState(false);
  const [message, setMessage] = useState("");
  const badgeId = useId();
  const answers = buildAnswers(item.questions, input);
  const complete = isComplete(item.questions, answers);
  const canSendChat = message.trim() !== "" && !sending;
  // The spec keeper's questions are the hive's own words, `1. <headline>` and plain words, so they stay plain text.
  // Every other question is a session's, written in Markdown.
  const plain = item.issueIds !== undefined;

  async function send(signoff: boolean) {
    setSending(true);
    try {
      await sendAnswer(item.id, signoff ? { answers, signoff: true } : { answers });
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send the answer.");
      setSending(false);
    }
  }

  async function sendChat() {
    const text = message.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      await sendAnswer(item.id, { chat: text });
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send the message.");
      setSending(false);
    }
  }

  return (
    <div className={styles.card}>
      {item.questions.map((q, n) => {
        const e = item.explained?.[n] ?? null;
        const picks = input.picks[q.question] ?? [];
        const legend = (
          <>
            <Chip>{q.header}</Chip>
            <span className={styles.text}>
              {plain ? q.question : <Markdown variant="inline">{q.question}</Markdown>}
            </span>
          </>
        );
        // Chat about this swaps only the body, so the question you're talking about stays in view. A div, since the
        // question's Markdown may hold blocks a <p> can't.
        if (chatting) {
          return (
            <div key={q.question} className={styles.question}>
              <div className={styles.legend}>{legend}</div>
            </div>
          );
        }
        return (
          <fieldset key={q.question} className={styles.question}>
            <legend className={styles.legend}>{legend}</legend>
            {e ? (
              <>
                <IssueParts issue={e.issue} asked repeatOf={e.repeatOf ?? undefined} />
                <details className={styles.fold}>
                  <summary className={styles.summary}>Details</summary>
                  <IssueWriteUp issue={e.issue} />
                </details>
              </>
            ) : null}
            {q.multiSelect ? <p className={styles.hint}>Pick any that apply.</p> : null}
            <div className={styles.options}>
              {q.options.map((option) => {
                // The keeper's recommended choice, read from the item, never from the description's wording.
                const recommended = e !== null && option.label === e.recommended;
                const button = (
                  <Button
                    key={option.label}
                    compact
                    className={recommended ? styles.recommended : undefined}
                    aria-describedby={recommended ? `${badgeId}-${n}` : undefined}
                    aria-pressed={picks.includes(option.label)}
                    title={(plain ? option.description : markdownToPlain(option.description)) || undefined}
                    onClick={() =>
                      setInput((prev) => ({
                        ...prev,
                        picks: {
                          ...prev.picks,
                          [q.question]: togglePick(prev.picks[q.question] ?? [], option.label, q.multiSelect),
                        },
                      }))
                    }
                  >
                    {option.label}
                  </Button>
                );
                if (!recommended) return button;
                // The badge sits beside the button, so the button's name stays its label.
                return (
                  <span key={option.label} className={styles.choice}>
                    {button}
                    <Badge id={`${badgeId}-${n}`}>Recommended</Badge>
                  </span>
                );
              })}
            </div>
            {q.options.some((o) => o.description) ? (
              <ul className={styles.descriptions}>
                {q.options
                  .filter((o) => o.description)
                  .map((o) => (
                    <li key={o.label}>
                      <strong>{o.label}:</strong>{" "}
                      {plain ? o.description : <Markdown variant="inline">{o.description}</Markdown>}
                    </li>
                  ))}
              </ul>
            ) : null}
            <input
              className={styles.free}
              type="text"
              aria-label={`Your own words for: ${q.question}`}
              placeholder="Or answer in your own words"
              value={input.free[q.question] ?? ""}
              onChange={(event) =>
                setInput((prev) => ({ ...prev, free: { ...prev.free, [q.question]: event.target.value } }))
              }
            />
          </fieldset>
        );
      })}
      {chatting ? (
        <>
          <label className={styles.messageLabel} htmlFor={`chat-about-${item.id}`}>
            Your message
          </label>
          <TextBox
            id={`chat-about-${item.id}`}
            className={styles.message}
            rows={3}
            autoFocus
            value={message}
            onSend={() => void sendChat()}
            canSend={canSendChat}
            onChange={(event) => setMessage(event.target.value)}
          />
          <div className={styles.options}>
            <Button variant="primary" disabled={!canSendChat} onClick={() => void sendChat()}>
              Send
            </Button>
            <Button disabled={sending} onClick={() => setChatting(false)}>
              Back to the question
            </Button>
          </div>
        </>
      ) : (
        <div className={styles.options}>
          {item.offersSignoff ? (
            <div className={styles.sendRow}>
              <Button
                variant="secondary"
                disabled={!complete || sending}
                title="Send your answers. Once the review is applied, you press Sign off."
                onClick={() => void send(false)}
              >
                Send
              </Button>
              <Button
                variant="secondary"
                disabled={!complete || sending}
                title="Send your answers. Once the review is applied, the card signs off and goes to Plan."
                onClick={() => void send(true)}
              >
                Send & sign off
              </Button>
            </div>
          ) : (
            <Button variant="primary" disabled={!complete || sending} onClick={() => void send(false)}>
              Send
            </Button>
          )}
          {canChatAbout(item) ? (
            <Button disabled={sending} onClick={() => setChatting(true)}>
              Chat about this
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}

function PermissionCard({ item, onError, answer }: CardProps<PermissionItem>) {
  const [sending, setSending] = useState(false);

  async function decide(allow: boolean) {
    setSending(true);
    try {
      await answer(item.id, { allow });
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not send the answer.");
      setSending(false);
    }
  }

  return (
    <div className={styles.card}>
      <p className={styles.text}>
        Allow <Chip mono>{item.toolName}</Chip>?
      </p>
      <p className={styles.detail}>{item.detail}</p>
      <div className={styles.options}>
        <Button variant="primary" disabled={sending} onClick={() => decide(true)}>
          Allow
        </Button>
        <Button disabled={sending} onClick={() => decide(false)}>
          Deny
        </Button>
      </div>
    </div>
  );
}

export function PendingCard({
  item,
  onError,
  answer = api.answer,
}: {
  item: PendingItem;
  onError: (message: string) => void;
  answer?: AnswerFn;
}) {
  // Keyed by id so a new item starts with fresh picks.
  return item.kind === "question" ? (
    <QuestionCard key={item.id} item={item} onError={onError} answer={answer} />
  ) : (
    <PermissionCard key={item.id} item={item} onError={onError} answer={answer} />
  );
}
