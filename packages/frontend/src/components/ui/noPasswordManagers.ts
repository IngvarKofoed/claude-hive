/**
 * The attributes password managers check before they offer to fill a field, each one that vendor's own "ignore this
 * field" hint. TextBox and TextField spread them last, so a caller can't turn them off, and the list changes here
 * when a manager changes its hint (docs/DESIGN-PRINCIPLES.md, Keys).
 */
export const NO_PASSWORD_MANAGERS = {
  // LastPass
  "data-lpignore": "true",
  // 1Password
  "data-1p-ignore": "true",
  // Bitwarden
  "data-bwignore": "true",
  // Dashlane
  "data-form-type": "other",
} as const;
