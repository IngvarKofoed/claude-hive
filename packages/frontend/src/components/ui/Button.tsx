import type { ComponentPropsWithRef } from "react";
import styles from "./Button.module.css";

/** A button's own props, its `ref` included: React 19 hands it on with the rest. */
interface Props extends ComponentPropsWithRef<"button"> {
  variant?: "primary" | "secondary" | "ghost";
  compact?: boolean;
}

export function Button({ variant = "secondary", compact = false, className, type = "button", ...rest }: Props) {
  const classes = [styles.button, className].filter(Boolean).join(" ");
  return <button {...rest} type={type} className={classes} data-variant={variant} data-compact={compact || undefined} />;
}
