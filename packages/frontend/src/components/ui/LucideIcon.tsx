import { createElement } from "react";
import { ICON_SHAPES, plainAttributes, type IconNode } from "@hive/shared";
import styles from "./LucideIcon.module.css";

const DRAWN = new Set<string>(ICON_SHAPES);

/**
 * A Lucide icon drawn from its stored shapes (docs/specs/2026-12-15-icons-for-projects.md, Drawing a mark): one React
 * element per shape Lucide uses, plus `polygon`, and nothing else, each with only the attributes the server would store
 * (`plainAttributes`), so a tampered row can't hand React a prop. Never HTML from data. Decorative: whatever it marks
 * is named beside it. It fills the box it sits in, so the caller sizes that box; its strokes take `currentColor`.
 */
export function LucideIcon({ node, className }: { node: IconNode; className?: string }) {
  return (
    <svg
      className={[styles.icon, className].filter(Boolean).join(" ")}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {node.map(([shape, attributes], i) =>
        DRAWN.has(shape) ? createElement(shape, { ...plainAttributes(attributes), key: i }) : null,
      )}
    </svg>
  );
}
