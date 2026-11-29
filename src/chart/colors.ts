import { ancestorsOf, childrenOf, hasChildren, type Id, type Project } from "../model/project";

/** Palette keys, in the order top-level phases are given them. Tokens: --c-<key> in App.css. */
export const PHASE_COLORS = ["blue", "teal", "purple", "amber", "pink", "green", "orange", "red"] as const;
/** Everything the picker offers (slate = the default milestone colour). */
export const PALETTE = [...PHASE_COLORS, "slate"] as const;
export const COLOR_NAMES: Record<string, string> = {
  blue: "Blue", teal: "Teal", purple: "Purple", amber: "Amber", pink: "Pink",
  green: "Green", orange: "Orange", red: "Red", slate: "Slate",
};

/**
 * Colour of every task, as palette keys. A task's own colour wins; otherwise it
 * takes the nearest coloured group above it; otherwise its top-level phase's
 * automatic colour (phases take PHASE_COLORS in order). Outside any phase,
 * tasks are blue and milestones slate.
 */
export function taskColors(p: Project): Map<Id, string> {
  const auto = new Map<Id, string>();
  let n = 0;
  for (const t of childrenOf(p, null)) if (hasChildren(p, t.id)) auto.set(t.id, PHASE_COLORS[n++ % PHASE_COLORS.length]);
  const out = new Map<Id, string>();
  for (const t of Object.values(p.tasks)) {
    let c = t.color;
    if (!c) for (const a of ancestorsOf(p, t.id)) if ((c = p.tasks[a]?.color ?? null)) break;
    if (!c) {
      const top = [t.id, ...ancestorsOf(p, t.id)].pop()!;
      c = auto.get(top) ?? null;
    }
    out.set(t.id, c ?? (t.duration === 0 && !hasChildren(p, t.id) ? "slate" : "blue"));
  }
  return out;
}

/** The CSS custom property for a palette key. */
export const colorVar = (key: string) => `var(--c-${key})`;
