/**
 * Critical path: the chain of linked work that drives the plan's end date, using the same
 * link rules as the scheduler.
 *
 * It's worked out on the plan as linked: every task that has a link into it is taken at
 * the earliest date its links allow (days added by hand on top of that don't count: they
 * would otherwise hide the chain behind them), while a task with no links in keeps the
 * date it was placed on (nothing else sets it). A pinned milestone keeps its date too.
 *
 * Slack (total float) of a plain task or milestone, on that plan: how many working days it
 * can slip before the plan's last end date moves.
 *   - With nothing after it: the working days from its end to the plan's end.
 *   - Otherwise, the least over the links it gates of (that link's own give + the slack of
 *     the task it gates). A link's give is how far the dependent starts after the earliest
 *     that link allows (0 when the link holds it in place).
 * Critical = no slack. A critical link holds its dependent in place and joins two critical
 * tasks. Groups aren't scored: their tasks are. Slack counts each task's own region's
 * working days.
 */
import { edit, hasChildren, incomingLinks, inTaskRegion, outgoingLinks, spanOf, type Id, type Project } from "./project";
import { workdaysBetween } from "./calendar";
import { enforce, linkRequiredStart } from "./schedule";

/** The plan with every linked task (not a pinned one) moved to the earliest its links allow. */
function asLinked(p0: Project): Project {
  const early = new Date(1970, 0, 1);
  return edit(p0, (d) => {
    const linked = Object.keys(d.tasks).filter((id) => !hasChildren(d.project, id) && !d.tasks[id].pinned && incomingLinks(d.project, id).some((l) => d.tasks[l.source]));
    for (const id of linked) d.updateTask(id, { start: early, planned: early });
    enforce(d, linked);
  }).project;
}

export interface CriticalPath {
  /** Slack in working days, per plain task / milestone. */
  slack: Map<Id, number>;
  critical: Set<Id>;
  criticalLinks: Set<Id>;
}

export function criticalPath(p0: Project): CriticalPath {
  const p = asLinked(p0);
  const leaves = Object.keys(p.tasks).filter((id) => !hasChildren(p, id));
  const slack = new Map<Id, number>();
  const critical = new Set<Id>();
  const criticalLinks = new Set<Id>();
  if (!leaves.length) return { slack, critical, criticalLinks };
  let end = spanOf(p, leaves[0]).end;
  for (const id of leaves) {
    const e = spanOf(p, id).end;
    if (e > end) end = e;
  }
  // How far each link's dependent already sits past what the link asks for.
  const give = new Map<Id, number>();
  for (const l of Object.values(p.links)) {
    if (!p.tasks[l.source] || !p.tasks[l.target] || hasChildren(p, l.source) || hasChildren(p, l.target)) continue;
    const req = linkRequiredStart(p, l);
    if (!req) continue;
    const at = spanOf(p, l.target).start;
    give.set(l.id, at <= req ? 0 : inTaskRegion(p, l.target, () => workdaysBetween(req, at)));
  }
  const visiting = new Set<Id>();
  const slackOf = (id: Id): number => {
    const known = slack.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return Infinity; // a dependency loop (old data): don't follow it round
    visiting.add(id);
    let s = Math.max(0, inTaskRegion(p, id, () => workdaysBetween(spanOf(p, id).end, end)));
    for (const l of outgoingLinks(p, id)) {
      const g = give.get(l.id);
      if (g === undefined) continue;
      s = Math.min(s, g + slackOf(l.target));
    }
    visiting.delete(id);
    slack.set(id, s);
    return s;
  };
  for (const id of leaves) if (slackOf(id) === 0) critical.add(id);
  for (const l of Object.values(p.links)) if (give.get(l.id) === 0 && critical.has(l.source) && critical.has(l.target)) criticalLinks.add(l.id);
  return { slack, critical, criticalLinks };
}
