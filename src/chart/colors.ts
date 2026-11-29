import { childrenOf, hasChildren, type Id, type Project } from "../model/project";

/** Palette keys, in the order top-level phases are given them. Tokens: --c-<key> in App.css. */
export const PHASE_COLORS = ["blue", "teal", "purple", "amber", "pink", "green", "orange", "red"] as const;
/** Everything the picker offers (slate = the default milestone colour). */
export const PALETTE = [...PHASE_COLORS, "slate"] as const;
export const COLOR_NAMES: Record<string, string> = {
  blue: "Blue", teal: "Teal", purple: "Purple", amber: "Amber", pink: "Pink",
  green: "Green", orange: "Orange", red: "Red", slate: "Slate",
};

/**
 * Colour of every task, as palette keys. Every group (a task with subtasks),
 * at any depth, gets its own colour: the next in PHASE_COLORS down the
 * outline, skipping the colour of the group it sits in, so a nested group
 * always stands apart. Plain tasks and milestones take the colour of the group
 * directly above them. A colour picked by hand wins for that task (and, on a
 * group, for the tasks directly in it). Outside any group, tasks are blue and
 * milestones slate. Colours follow position, so moved or pasted tasks recolour
 * to fit where they land.
 */
export function taskColors(p: Project): Map<Id, string> {
  const out = new Map<Id, string>();
  let n = 0;
  const walk = (parent: Id | null, parentColor: string | null) => {
    for (const t of childrenOf(p, parent)) {
      if (hasChildren(p, t.id)) {
        let c = t.color;
        if (!c) {
          c = PHASE_COLORS[n++ % PHASE_COLORS.length];
          if (c === parentColor) c = PHASE_COLORS[n++ % PHASE_COLORS.length];
        }
        out.set(t.id, c);
        walk(t.id, c);
      } else {
        out.set(t.id, t.color ?? parentColor ?? (t.duration === 0 ? "slate" : "blue"));
      }
    }
  };
  walk(null, null);
  return out;
}

/** The CSS custom property for a palette key. */
export const colorVar = (key: string) => `var(--c-${key})`;
