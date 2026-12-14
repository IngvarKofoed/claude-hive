// The hive's entries in a box's `/` list: the place's lane actions, named `hive:<name>`
// (docs/specs/2026-12-14-commands-in-all-chats.md, Where `commands` is passed).
import { HIVE_COMMAND_NAME, type LaneActionState } from "@hive/shared";
import type { HiveCommand } from "./ui/commandWord";

/**
 * The actions that have a `hive:` name, as list entries, in the place's order: Stop, Send back, Start and Park have none,
 * so they're left out. Each entry carries the action's label and its greyed reason, and picking it presses the action
 * through the place's own `press`, so its confirm row and error come from there.
 */
export function hiveCommandsOf(actions: readonly LaneActionState[], press: (action: LaneActionState) => void): HiveCommand[] {
  return actions.flatMap((action) => {
    const name = (HIVE_COMMAND_NAME as Record<string, string | undefined>)[action.id];
    if (!name) return [];
    return [{ name, label: action.label, enabled: action.enabled, reason: action.reason, press: () => press(action) }];
  });
}
