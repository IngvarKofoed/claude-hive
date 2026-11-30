import { useEffect, useRef, useState } from "react";
import { DEFAULT_NOTIFY_TEXTS, type NotifyTexts } from "@hive/shared";

/**
 * The three text fields' drafts. Each field whose draft still equals the previously saved value takes a new saved
 * value (another tab's save, or a first load); a field you've edited keeps your text.
 */
export function useTextDrafts(saved: NotifyTexts | undefined) {
  const [draft, setDraft] = useState<NotifyTexts>({ ...DEFAULT_NOTIFY_TEXTS });
  const previous = useRef<NotifyTexts | null>(null);
  useEffect(() => {
    if (!saved) return;
    const before = previous.current;
    previous.current = saved;
    if (!before) setDraft({ ...saved });
    else {
      setDraft((d) => ({
        title: d.title === before.title ? saved.title : d.title,
        subtitle: d.subtitle === before.subtitle ? saved.subtitle : d.subtitle,
        message: d.message === before.message ? saved.message : d.message,
      }));
    }
  }, [saved?.title, saved?.subtitle, saved?.message]); // eslint-disable-line react-hooks/exhaustive-deps
  return [draft, setDraft] as const;
}
