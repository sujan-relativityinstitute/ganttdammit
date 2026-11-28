import type { GanttStatic, Link } from "dhtmlx-gantt";

/** How far in from the successor bar's left edge the arrow lands (px). */
const DROP_INSET = 12;
const ARROW_W = 10; // arrow base width
const ARROW_H = 7; // arrow length
const HIT = 10; // invisible stroke width so the 2px line is easy to click
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Finish-to-start dependencies drawn as a "┐" in the timeline: a horizontal
 * line out of the end of the predecessor's bar, then straight down (or up)
 * onto the successor's bar, with the arrow landing just inside its left edge.
 *
 * dhtmlx's link routing isn't configurable, and custom link layers
 * (addLinkLayer) are PRO-only, so this draws an SVG overlay inside the
 * timeline from public API (getTaskPosition + change events) and hides the
 * native drawing for FS links. Other link types keep the native drawing.
 * Each path carries data-link-id, so click / double-click (delete) still
 * behave like native links.
 *
 * Call after gantt.init(), once the timeline element exists.
 */
export function installElbowLinks(gantt: GanttStatic) {
  const isFS = (link: Link) => String(link.type) === String(gantt.config.links.finish_to_start);

  const prevLinkClass = gantt.templates.link_class;
  gantt.templates.link_class = (link: Link) =>
    [prevLinkClass?.(link) ?? "", isFS(link) ? "gd-native-link-hidden" : ""].join(" ").trim();

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.classList.add("gd-links");

  const draw = () => {
    frame = 0;
    const host = gantt.$task_data as HTMLElement | undefined;
    if (!host) return;
    if (svg.parentNode !== host) host.appendChild(svg); // re-attach after a full re-render
    svg.setAttribute("width", String(host.scrollWidth));
    svg.setAttribute("height", String(host.scrollHeight));
    svg.replaceChildren(...gantt.getLinks().filter(isFS).map(renderLink).filter((g): g is SVGGElement => !!g));
  };

  const renderLink = (link: Link): SVGGElement | null => {
    if (!gantt.isTaskExists(link.source) || !gantt.isTaskExists(link.target)) return null;
    if (!gantt.isTaskVisible(link.source) || !gantt.isTaskVisible(link.target)) return null;
    const s = barBox(gantt, gantt.getTask(link.source));
    const t = barBox(gantt, gantt.getTask(link.target));

    const x1 = s.left + s.width; // end of the predecessor
    const y1 = s.top + s.height / 2; // its vertical middle
    const xd = t.left + Math.min(DROP_INSET, t.width / 2); // drop column on the successor
    const down = t.top >= s.top;
    const tip = down ? t.top : t.top + t.height; // successor's top edge (bottom if it's above)
    const shaftEnd = down ? tip - ARROW_H : tip + ARROW_H;
    const d = `M ${x1} ${y1} H ${xd} V ${shaftEnd}`;
    const head = `${xd - ARROW_W / 2},${shaftEnd} ${xd + ARROW_W / 2},${shaftEnd} ${xd},${tip}`;

    const g = document.createElementNS(SVG_NS, "g");
    // gantt_task_link: dhtmlx delegates link click/dblclick (delete) by this class
    g.classList.add("gd-link", "gantt_task_link");
    g.setAttribute(gantt.config.link_attribute, String(link.id));
    g.append(
      svgEl("path", { d, class: "gd-link-hit", "stroke-width": String(HIT) }),
      svgEl("path", { d, class: "gd-link-line" }),
      svgEl("polygon", { points: head, class: "gd-link-head" }),
    );
    return g;
  };

  // Redraw (at most once per frame) whenever bars or links can have moved.
  let frame = 0;
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(draw);
    return true;
  };
  for (const ev of [
    "onGanttRender", "onDataRender", "onParse", "onClear",
    "onAfterTaskAdd", "onAfterTaskUpdate", "onAfterTaskDelete", "onTaskDrag", "onAfterTaskDrag",
    "onAfterLinkAdd", "onAfterLinkUpdate", "onAfterLinkDelete",
    "onTaskOpened", "onTaskClosed", "onAfterTaskMove", "onTaskIdChange",
  ]) {
    gantt.attachEvent(ev as any, schedule);
  }
  schedule();
}

/** The bar's drawn rectangle in timeline coordinates. */
function barBox(gantt: GanttStatic, task: any) {
  const p = gantt.getTaskPosition(task, task.start_date, task.end_date);
  const rowH = p.rowHeight ?? gantt.config.row_height;
  const barH = Math.min(p.height ?? rowH, rowH);
  return { left: p.left, width: p.width, top: p.top + (rowH - barH) / 2, height: barH };
}

function svgEl(tag: string, attrs: Record<string, string>) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}
