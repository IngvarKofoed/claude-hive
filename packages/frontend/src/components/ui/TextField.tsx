import type { ComponentPropsWithRef } from "react";
import { NO_PASSWORD_MANAGERS } from "./noPasswordManagers";

type Props = Omit<ComponentPropsWithRef<"input">, "type">;

/**
 * Every one-line text field on the page (docs/DESIGN-PRINCIPLES.md, Keys). It keeps the browser's own Enter and adds
 * no class: each field keeps its own look. It carries the password managers' ignore attributes, which a caller can't
 * turn off.
 */
export function TextField(props: Props) {
  return <input {...props} type="text" {...NO_PASSWORD_MANAGERS} />;
}
