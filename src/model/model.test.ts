import { beforeEach, describe, expect, it } from "vitest";
import { setWorkWeek } from "./calendar";

// These tests count calendar days: every day is a working day here (calendar.test.ts covers Mon–Fri).
beforeEach(() => setWorkWeek([true, true, true, true, true, true, true]));
import {
  addLink,
  deleteMany,
  copyTasks,
  pasteTasks,
  deleteLink,
  applyEntry,
  createBelow,
  createTask,
  deleteTask,
  indent,
  insertAfter,
  moveTo,
  indentMany,
  outdentMany,
  moveStep,
  setDone,
  setProgress,
  moveDates,
  shiftMany,
  updateLink,
  outdent,
  resize,
} from "./ops";
import { edit, emptyProject, isDone, plannedSpanOf, spanOf, visibleRows, FF, SS, type Project } from "./project";
import { enforce } from "./schedule";
import { History } from "./history";
import { parseEntry } from "../entry/parseEntry";

const D = (m: number, d: number) => new Date(2026, m - 1, d);
const fmt = (x: Date) => `${x.getMonth() + 1}/${x.getDate()}`;
const span = (p: Project, id: string) => {
  const s = spanOf(p, id);
  return `${fmt(s.start)}-${fmt(new Date(s.end.getTime() - 86_400_000))}`;
};
const outline = (p: Project) => visibleRows(p).map((r) => "  ".repeat(r.level) + r.task.text);

/** Build a project; returns it plus a name -> id map. */
function build(fn: (d: import("./project").Draft, ids: Record<string, string>) => void) {
  const ids: Record<string, string> = {};
  const { project } = edit(emptyProject(), (d) => fn(d, ids));
  return { project, ids };
}
const task = (d: import("./project").Draft, ids: Record<string, string>, name: string, start: Date, dur: number, parent?: string) => {
  ids[name] = createTask(d, { parentId: parent ? ids[parent] : null, start });
  d.updateTask(ids[name], { text: name, duration: dur });
};

describe("tree operations", () => {
  it("moveStep swaps with the sibling above/below, and stops at the ends of its group", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 1), 1);
      task(d, ids, "B", D(12, 1), 1);
      task(d, ids, "a1", D(12, 1), 1, "B");
      task(d, ids, "a2", D(12, 1), 1, "B");
      task(d, ids, "C", D(12, 1), 1);
    });
    let p = edit(project, (d) => moveStep(d, ids.B, -1)).project;
    expect(outline(p)).toEqual(["B", "  a1", "  a2", "A", "C"]);
    p = edit(p, (d) => moveStep(d, ids.B, -1)).project; // already first: no change
    expect(outline(p)).toEqual(["B", "  a1", "  a2", "A", "C"]);
    p = edit(p, (d) => moveStep(d, ids.a1, 1)).project;
    expect(outline(p)).toEqual(["B", "  a2", "  a1", "A", "C"]);
    p = edit(p, (d) => moveStep(d, ids.a1, 1)).project; // last in its group: stays inside B
    expect(outline(p)).toEqual(["B", "  a2", "  a1", "A", "C"]);
    p = edit(p, (d) => moveStep(d, ids.B, 1)).project;
    expect(outline(p)).toEqual(["A", "B", "  a2", "  a1", "C"]);
  });

  it("createBelow adds at the same level, right below", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 1), 2);
      task(d, ids, "B", D(12, 1), 2);
    });
    const r = edit(project, (d) => d.updateTask(createBelow(d, ids.A), { text: "A2" }));
    expect(outline(r.project)).toEqual(["A", "A2", "B"]);
  });

  it("indent / outdent", () => {
    const { project, ids } = build((d, ids) => {
      for (const n of ["P", "A", "B"]) task(d, ids, n, D(12, 1), 2);
    });
    let p = edit(project, (d) => {
      indent(d, ids.A);
      indent(d, ids.B);
    }).project;
    expect(outline(p)).toEqual(["P", "  A", "  B"]);
    p = edit(p, (d) => indent(d, ids.B)).project;
    expect(outline(p)).toEqual(["P", "  A", "    B"]);
    p = edit(p, (d) => outdent(d, ids.B)).project;
    expect(outline(p)).toEqual(["P", "  A", "  B"]);
    expect(edit(p, (d) => expect(indent(d, ids.P).error).toBeDefined()).diff.tasks.size).toBe(0);
  });

  it("a summary spans its subtasks but keeps its own dates", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "P", D(11, 1), 1);
      task(d, ids, "A", D(12, 1), 3, "P");
      task(d, ids, "B", D(12, 10), 2, "P");
    });
    expect(span(project, ids.P)).toBe("12/1-12/11");
    const p = edit(project, (d) => {
      outdent(d, ids.A);
      outdent(d, ids.B);
    }).project;
    expect(span(p, ids.P)).toBe("11/1-11/1");
  });

  it("delete removes subtasks and their links", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "P", D(12, 1), 1);
      task(d, ids, "A", D(12, 1), 2, "P");
      task(d, ids, "X", D(12, 20), 2);
      addLink(d, ids.A, ids.X);
    });
    const p = edit(project, (d) => deleteTask(d, ids.P)).project;
    expect(outline(p)).toEqual(["X"]);
    expect(Object.keys(p.links)).toHaveLength(0);
  });
});

describe("dependencies", () => {
  const chain = () =>
    build((d, ids) => {
      task(d, ids, "A", D(12, 1), 5); // 12/1-12/5
      task(d, ids, "B", D(11, 28), 3);
      task(d, ids, "C", D(12, 2), 2);
      addLink(d, ids.B, ids.C);
    });

  it("linking pushes the dependent and cascades", () => {
    const { project, ids } = chain();
    const p = edit(project, (d) => addLink(d, ids.A, ids.B)).project;
    expect(span(p, ids.B)).toBe("12/6-12/8");
    expect(span(p, ids.C)).toBe("12/9-12/10");
  });

  it("dependents follow a predecessor later and back, but not past where they were put", () => {
    const { project, ids } = chain();
    let p = edit(project, (d) => addLink(d, ids.A, ids.B)).project;
    p = edit(p, (d) => moveDates(d, ids.A, D(12, 10))).project;
    expect(span(p, ids.B)).toBe("12/15-12/17");
    expect(span(p, ids.C)).toBe("12/18-12/19");
    p = edit(p, (d) => moveDates(d, ids.A, D(12, 1))).project;
    expect(span(p, ids.B)).toBe("12/6-12/8");
    expect(span(p, ids.C)).toBe("12/9-12/10");
    p = edit(p, (d) => moveDates(d, ids.A, D(11, 1))).project;
    expect(span(p, ids.B)).toBe("11/28-11/30"); // its own spot
    expect(span(p, ids.C)).toBe("12/2-12/3");
  });

  it("another gating task holds a dependent when one moves back", () => {
    const { project, ids } = chain();
    let p = edit(project, (d) => {
      const x = createTask(d, { parentId: null, start: D(12, 1) });
      d.updateTask(x, { text: "X", duration: 9 }); // ends 12/9
      addLink(d, ids.A, ids.B);
      addLink(d, x, ids.B);
    }).project;
    p = edit(p, (d) => moveDates(d, ids.A, D(12, 10))).project;
    expect(span(p, ids.B)).toBe("12/15-12/17");
    p = edit(p, (d) => moveDates(d, ids.A, D(12, 1))).project;
    expect(span(p, ids.B)).toBe("12/10-12/12"); // X still holds it
  });

  it("shortening a predecessor lets dependents come back", () => {
    const { project, ids } = chain();
    let p = edit(project, (d) => addLink(d, ids.A, ids.B)).project;
    p = edit(p, (d) => resize(d, ids.A, D(12, 1), 8)).project;
    expect(span(p, ids.B)).toBe("12/9-12/11");
    p = edit(p, (d) => resize(d, ids.A, D(12, 1), 3)).project;
    expect(span(p, ids.B)).toBe("12/4-12/6");
  });

  it("a dependent dragged too early snaps back", () => {
    const { project, ids } = chain();
    let p = edit(project, (d) => addLink(d, ids.A, ids.B)).project;
    p = edit(p, (d) => moveDates(d, ids.B, D(12, 2))).project;
    expect(span(p, ids.B)).toBe("12/6-12/8");
  });

  it("resizing a predecessor pushes", () => {
    const { project, ids } = chain();
    let p = edit(project, (d) => addLink(d, ids.A, ids.B)).project;
    p = edit(p, (d) => resize(d, ids.A, D(12, 1), 8)).project;
    expect(span(p, ids.B)).toBe("12/9-12/11");
  });

  it("groups take no dependencies: links to or from a group are refused", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 1), 5);
      task(d, ids, "P", D(12, 1), 1);
      task(d, ids, "X", D(11, 29), 2, "P");
    });
    edit(project, (d) => {
      expect(addLink(d, ids.A, ids.P).error).toMatch(/Groups/);
      expect(addLink(d, ids.P, ids.A).error).toMatch(/Groups/);
      expect(addLink(d, ids.A, ids.X).error).toBeUndefined(); // a task inside: fine
    });
  });

  it("indenting a task under a gated task: the gate (and links out) move to the indented task", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 1), 5);
      task(d, ids, "B", D(12, 1), 2); // gated by A
      task(d, ids, "k", D(12, 1), 1);
      task(d, ids, "Z", D(12, 1), 1); // follows B
      addLink(d, ids.A, ids.B);
      addLink(d, ids.B, ids.Z);
    });
    const p = edit(project, (d) => moveTo(d, ids.k, ids.B, 0)).project; // k under B: B becomes a group
    const ls = Object.values(p.links).map((l) => `${p.tasks[l.source].text}>${p.tasks[l.target].text}`).sort();
    expect(ls).toEqual(["A>k", "k>Z"]);
    expect(span(p, ids.k)).toBe("12/6-12/6"); // the gate applies to k now
  });

  it("SS and FF with lag", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 1), 5);
      task(d, ids, "B", D(11, 20), 2);
      task(d, ids, "C", D(11, 20), 2);
    });
    const p = edit(project, (d) => {
      addLink(d, ids.A, ids.B, SS, 2); // B.start >= 12/3
      addLink(d, ids.A, ids.C, FF); // C.end >= 12/6 -> C 12/4-12/5
    }).project;
    expect(span(p, ids.B)).toBe("12/3-12/4");
    expect(span(p, ids.C)).toBe("12/4-12/5");
  });

  it("refuses loops, including through parent/subtask", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 1), 2);
      task(d, ids, "B", D(12, 1), 2);
      task(d, ids, "P", D(12, 1), 1);
      task(d, ids, "K", D(12, 1), 2, "P");
      addLink(d, ids.A, ids.B);
      addLink(d, ids.K, ids.A); // K (in P) -> A -> B
    });
    edit(project, (d) => {
      expect(addLink(d, ids.B, ids.A).error).toMatch(/loop/);
      expect(addLink(d, ids.B, ids.K).error).toMatch(/loop/); // K feeds A
      expect(addLink(d, ids.P, ids.K).error).toMatch(/parent|Groups/);
    });
  });

  it("an existing loop in old data stops instead of running forever", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "N", D(12, 1), 1);
      task(d, ids, "T3", D(12, 1), 2, "N");
      task(d, ids, "A2", D(12, 1), 2);
    });
    const r = edit(project, (d) => {
      d.putLink({ id: "l1", source: ids.T3, target: ids.A2, type: 0, lag: 0 });
      d.putLink({ id: "l2", source: ids.A2, target: ids.N, type: 0, lag: 0 });
      expect(enforce(d, Object.keys(d.tasks)).loopAt).toBeDefined();
    });
    // nothing in the loop was moved
    expect(span(r.project, ids.T3)).toBe("12/1-12/2");
    expect(span(r.project, ids.A2)).toBe("12/1-12/2");
  });

  it("FF/SF types computed from FF constant", () => expect(FF).toBe(2));
});

describe("removing a dependency", () => {
  // A 12/1-12/5 gates B (planned 12/2) and C follows B.
  const chain = () =>
    build((d, ids) => {
      task(d, ids, "A", D(12, 1), 5);
      task(d, ids, "B", D(12, 2), 2);
      task(d, ids, "C", D(12, 4), 1);
      task(d, ids, "X", D(12, 1), 3);
    });
  const link = (p: Project, s: string, t: string) => {
    let id = "";
    const r = edit(p, (d) => (id = addLink(d, s, t).id!));
    return { p: r.project, id };
  };

  it("a task with no gates left stays where it is, and so does everything after it", () => {
    const { project, ids } = chain();
    let { p } = link(project, ids.B, ids.C);
    const ab = link(p, ids.A, ids.B);
    p = ab.p;
    expect(span(p, ids.B)).toBe("12/6-12/7");
    expect(span(p, ids.C)).toBe("12/8-12/8");
    p = edit(p, (d) => deleteLink(d, ab.id)).project;
    expect(span(p, ids.B)).toBe("12/6-12/7");
    expect(span(p, ids.C)).toBe("12/8-12/8");
    // …and it's free to move earlier now
    p = edit(p, (d) => moveDates(d, ids.B, D(12, 2))).project;
    expect(span(p, ids.B)).toBe("12/2-12/3");
  });

  it("a task held by another dependency comes back only as far as that allows", () => {
    const { project, ids } = chain();
    let { p } = link(project, ids.X, ids.B); // X ends 12/3: B 12/4
    const ab = link(p, ids.A, ids.B);
    p = edit(ab.p, (d) => deleteLink(d, ab.id)).project;
    expect(span(p, ids.B)).toBe("12/4-12/5");
  });

  it("a task the user moved after being pushed stays where they put it", () => {
    const { project, ids } = chain();
    const ab = link(project, ids.A, ids.B);
    let p = edit(ab.p, (d) => moveDates(d, ids.B, D(12, 10))).project;
    p = edit(p, (d) => deleteLink(d, ab.id)).project;
    expect(span(p, ids.B)).toBe("12/10-12/11");
  });

  it("deleting the gating task leaves its dependent where it is", () => {
    const { project, ids } = chain();
    const { p } = link(project, ids.A, ids.B);
    const q = edit(p, (d) => deleteTask(d, ids.A)).project;
    expect(span(q, ids.B)).toBe("12/6-12/7");
  });

  it("with another gate left, a task snaps back to the latest remaining one", () => {
    const { project, ids } = chain();
    let { p } = link(project, ids.X, ids.B); // X ends 12/3 → B from 12/4
    const ab = link(p, ids.A, ids.B); // A ends 12/5 → B from 12/6
    p = edit(ab.p, (d) => deleteLink(d, ab.id)).project;
    expect(span(p, ids.B)).toBe("12/4-12/5"); // back to X's gate
  });

});

describe("quick entry", () => {
  it("[1/25, 4m] makes the task run through May 24", () => {
    const { project, ids } = build((d, ids) => task(d, ids, "A", D(12, 1), 2));
    const p = edit(project, (d) => applyEntry(d, ids.A, parseEntry("A [1/25/27, 4m]"))).project;
    expect(p.tasks[ids.A].duration).toBe(120);
    const e = new Date(p.tasks[ids.A].start.getTime()); e.setDate(e.getDate() + 119);
    expect(e).toEqual(new Date(2027, 4, 24));
  });

  it("applies name and dates", () => {
    const { project, ids } = build((d, ids) => task(d, ids, "T", D(12, 1), 5));
    const p = edit(project, (d) => applyEntry(d, ids.T, parseEntry("Design [12/3; 4]", D(11, 27)))).project;
    expect(p.tasks[ids.T].text).toBe("Design");
    expect(span(p, ids.T)).toBe("12/3-12/6");
  });
});

describe("done checkbox", () => {
  const setup = () =>
    build((d, ids) => {
      task(d, ids, "P", D(12, 1), 1);
      task(d, ids, "a", D(12, 1), 2, "P");
      task(d, ids, "b", D(12, 1), 3, "P");
      task(d, ids, "c", D(12, 1), 1, "P");
      d.updateTask(ids.a, { progress: 0.4 });
      d.updateTask(ids.b, { progress: 1 });
    });
  it("ticking a task makes it 100%; unticking restores its value", () => {
    const { project, ids } = setup();
    let p = edit(project, (d) => setDone(d, ids.a, true)).project;
    expect(p.tasks[ids.a].progress).toBe(1);
    expect(isDone(p, ids.a)).toBe(true);
    p = edit(p, (d) => setDone(d, ids.a, false)).project;
    expect(p.tasks[ids.a].progress).toBe(0.4);
  });
  it("the reported case: ticked tasks stay ticked after a group tick + untick", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "FATP", D(12, 1), 1);
      task(d, ids, "Step 5", D(12, 1), 2, "FATP");
      task(d, ids, "Test 2", D(12, 1), 2, "FATP");
      task(d, ids, "OQA", D(12, 1), 2, "FATP");
    });
    let p = edit(project, (d) => {
      setDone(d, ids["Step 5"], true);
      setDone(d, ids["Test 2"], true);
      setProgress(d, ids.OQA, 0.55);
    }).project;
    p = edit(p, (d) => setDone(d, ids.FATP, true)).project;
    expect(["Step 5", "Test 2", "OQA"].map((n) => p.tasks[ids[n]].progress)).toEqual([1, 1, 1]);
    p = edit(p, (d) => setDone(d, ids.FATP, false)).project;
    expect(["Step 5", "Test 2", "OQA"].map((n) => p.tasks[ids[n]].progress)).toEqual([1, 1, 0.55]);
    // each ticked task still remembers its own earlier value
    p = edit(p, (d) => setDone(d, ids["Step 5"], false)).project;
    expect(p.tasks[ids["Step 5"]].progress).toBe(0);
  });
  it("nested groups keep their own snapshots", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "Outer", D(12, 1), 1);
      task(d, ids, "Inner", D(12, 1), 1, "Outer");
      task(d, ids, "i1", D(12, 1), 2, "Inner");
      task(d, ids, "o1", D(12, 1), 2, "Outer");
      d.updateTask(ids.i1, { progress: 0.3 });
      d.updateTask(ids.o1, { progress: 0.2 });
    });
    let p = edit(project, (d) => setDone(d, ids.Inner, true)).project;
    p = edit(p, (d) => setDone(d, ids.Outer, true)).project;
    p = edit(p, (d) => setDone(d, ids.Outer, false)).project;
    expect([p.tasks[ids.i1].progress, p.tasks[ids.o1].progress]).toEqual([1, 0.2]); // Inner stays ticked
    p = edit(p, (d) => setDone(d, ids.Inner, false)).project;
    expect(p.tasks[ids.i1].progress).toBe(0.3);
  });
  it("a task changed by hand after a group tick keeps its new value on untick", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "G", D(12, 1), 1);
      task(d, ids, "a", D(12, 1), 2, "G");
      task(d, ids, "b", D(12, 1), 2, "G");
    });
    let p = edit(project, (d) => setDone(d, ids.G, true)).project;
    p = edit(p, (d) => setProgress(d, ids.a, 0.8)).project;
    p = edit(p, (d) => setDone(d, ids.G, false)).project;
    expect([p.tasks[ids.a].progress, p.tasks[ids.b].progress]).toEqual([0.8, 0]);
  });
  it("ticking a group ticks every task in it; unticking restores each one", () => {
    const { project, ids } = setup();
    let p = edit(project, (d) => setDone(d, ids.P, true)).project;
    expect([ids.a, ids.b, ids.c].map((i) => p.tasks[i].progress)).toEqual([1, 1, 1]);
    expect(isDone(p, ids.P)).toBe(true);
    p = edit(p, (d) => setDone(d, ids.P, false)).project;
    expect([ids.a, ids.b, ids.c].map((i) => p.tasks[i].progress)).toEqual([0.4, 1, 0]);
  });
  it("a value set by hand after ticking becomes the truth", () => {
    const { project, ids } = setup();
    let p = edit(project, (d) => setDone(d, ids.a, true)).project;
    p = edit(p, (d) => setProgress(d, ids.a, 0.7)).project;
    p = edit(p, (d) => setDone(d, ids.a, true)).project;
    p = edit(p, (d) => setDone(d, ids.a, false)).project;
    expect(p.tasks[ids.a].progress).toBe(0.7);
  });
  it("unticking a task that was 100% by hand goes to 0", () => {
    const { project, ids } = setup();
    const p = edit(project, (d) => setDone(d, ids.b, false)).project;
    expect(p.tasks[ids.b].progress).toBe(0);
  });
});

describe("copy / paste", () => {
  const setup = () =>
    build((d, ids) => {
      task(d, ids, "X", D(12, 1), 2); // outside the selection
      task(d, ids, "P", D(12, 3), 1);
      task(d, ids, "a", D(12, 3), 2, "P");
      task(d, ids, "b", D(12, 5), 2, "P");
      task(d, ids, "Z", D(12, 20), 1);
      addLink(d, ids.X, ids.a); // incoming: severed
      addLink(d, ids.a, ids.b); // internal: kept
      addLink(d, ids.b, ids.Z); // outgoing: severed
    });
  it("pastes after the selected task, keeping nesting and internal links only", () => {
    const { project, ids } = setup();
    const clip = copyTasks(project, [ids.P]);
    expect(clip.tasks.map((t) => t.text)).toEqual(["P", "a", "b"]);
    expect(clip.links).toHaveLength(1);
    let roots: string[] = [];
    const p = edit(project, (d) => (roots = pasteTasks(d, clip, ids.Z))).project;
    expect(outline(p)).toEqual(["X", "P", "  a", "  b", "Z", "P", "  a", "  b"]);
    const newIds = new Set([roots[0], ...Object.values(p.tasks).filter((t) => t.parentId === roots[0]).map((t) => t.id)]);
    const touching = Object.values(p.links).filter((l) => newIds.has(l.source) || newIds.has(l.target));
    expect(touching).toHaveLength(1); // only the copied a → b
    expect(newIds.has(touching[0].source) && newIds.has(touching[0].target)).toBe(true);
    expect(Object.keys(p.links)).toHaveLength(4); // the originals untouched
  });
  it("a shift-selected run of siblings pastes in order; nothing selected pastes at the end", () => {
    const { project, ids } = setup();
    const clip = copyTasks(project, [ids.b, ids.a]);
    const p = edit(project, (d) => pasteTasks(d, clip, ids.a)).project;
    expect(outline(p)).toEqual(["X", "P", "  a", "  a", "  b", "  b", "Z"]);
    const q = edit(project, (d) => pasteTasks(d, copyTasks(project, [ids.X]), null)).project;
    expect(outline(q)).toEqual(["X", "P", "  a", "  b", "Z", "X"]);
  });
  it("copies keep dates, length, owner and progress; colour goes back to automatic", () => {
    const { project, ids } = setup();
    const base = edit(project, (d) => d.updateTask(ids.Z, { color: "red", owner: "Sam", progress: 0.5 })).project;
    let roots: string[] = [];
    const p = edit(base, (d) => (roots = pasteTasks(d, copyTasks(base, [ids.Z]), ids.Z))).project;
    const c = p.tasks[roots[0]], o = p.tasks[ids.Z];
    expect([c.text, c.start, c.duration, c.owner, c.progress]).toEqual([o.text, o.start, o.duration, o.owner, o.progress]);
    expect(c.color).toBeNull();
  });
});

describe("indent / outdent several", () => {
  it("Tab moves a selected run under the task above it, in order; Shift+Tab brings them back", () => {
    const { project, ids } = build((d, ids) => {
      for (const n of ["X", "A", "B", "C", "Y"]) task(d, ids, n, D(12, 1), 1);
    });
    let p = edit(project, (d) => indentMany(d, [ids.C, ids.A, ids.B])).project;
    expect(outline(p)).toEqual(["X", "  A", "  B", "  C", "Y"]);
    p = edit(p, (d) => outdentMany(d, [ids.A, ids.B, ids.C])).project;
    expect(outline(p)).toEqual(["X", "A", "B", "C", "Y"]);
  });
  it("a selected subtask of a selected task just moves along with it", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "X", D(12, 1), 1);
      task(d, ids, "P", D(12, 1), 1);
      task(d, ids, "k", D(12, 1), 1, "P");
    });
    const p = edit(project, (d) => indentMany(d, [ids.P, ids.k])).project;
    expect(outline(p)).toEqual(["X", "  P", "    k"]);
  });
});

describe("delete several", () => {
  it("removes the tasks, their subtasks and links; one undo-able edit restores everything exactly", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 1), 3);
      task(d, ids, "P", D(12, 1), 1);
      task(d, ids, "p1", D(12, 1), 2, "P");
      task(d, ids, "B", D(12, 1), 2);
      task(d, ids, "C", D(12, 1), 2);
      addLink(d, ids.A, ids.B); // pushes B after A
      addLink(d, ids.p1, ids.C);
    });
    const r = edit(project, (d) => deleteMany(d, [ids.A, ids.P]));
    expect(outline(r.project)).toEqual(["B", "C"]);
    expect(Object.keys(r.project.links)).toHaveLength(0);
    expect(r.project.tasks[ids.B].start).toEqual(D(12, 4)); // freed, no gates left: stays where it was
    // undo = put back the "before" rows the edit touched (as History does)
    const h = new History();
    h.record(project, r.project, r.diff);
    const back = h.undo(r.project)!.project;
    expect(back).toEqual(project);
  });
});

describe("insert into the chain (⋮ +)", () => {
  const chain3 = () =>
    build((d, ids) => {
      task(d, ids, "A", D(12, 1), 2);
      task(d, ids, "B", D(12, 1), 2);
      task(d, ids, "C", D(12, 1), 1);
      addLink(d, ids.A, ids.B);
    });
  const linksOf = (p: Project) => Object.values(p.links).map((l) => `${p.tasks[l.source].text}>${p.tasks[l.target].text}`).sort();
  it("A → B becomes A → new → B; the new task starts where A ends and B moves after it", () => {
    const { project, ids } = chain3();
    let nid = "";
    const p = edit(project, (d) => {
      nid = insertAfter(d, ids.A).id;
      d.updateTask(nid, { text: "N" });
    }).project;
    expect(outline(p)).toEqual(["A", "N", "B", "C"]);
    expect(linksOf(p)).toEqual(["A>N", "N>B"]);
    expect(span(p, nid)).toBe("12/3-12/7"); // default 5 days, from the day after A
    expect(span(p, ids.B)).toBe("12/8-12/9");
  });
  it("without an existing link, the new task still gates the next one", () => {
    const { project, ids } = chain3();
    const p = edit(project, (d) => d.updateTask(insertAfter(d, ids.B).id, { text: "N" })).project;
    expect(linksOf(p)).toEqual(["A>B", "B>N", "N>C"]);
  });
  it("at the end of a nest there's no next task to gate", () => {
    const { project, ids } = chain3();
    const p = edit(project, (d) => d.updateTask(insertAfter(d, ids.C).id, { text: "N" })).project;
    expect(linksOf(p)).toEqual(["A>B", "C>N"]);
  });
});

describe("deleting from a chain bridges it", () => {
  it("A → N → B, delete N: A → B, and B stays after A", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 1), 3);
      task(d, ids, "N", D(12, 1), 2);
      task(d, ids, "B", D(12, 1), 2);
      addLink(d, ids.A, ids.N);
      addLink(d, ids.N, ids.B);
    });
    const p = edit(project, (d) => deleteTask(d, ids.N)).project;
    expect(Object.values(p.links).map((l) => `${p.tasks[l.source].text}>${p.tasks[l.target].text}`)).toEqual(["A>B"]);
    expect(span(p, ids.B)).toBe("12/4-12/5");
  });
  it("several in a row deleted together: still bridged", () => {
    const { project, ids } = build((d, ids) => {
      for (const n of ["A", "M", "N", "B"]) task(d, ids, n, D(12, 1), 1);
      addLink(d, ids.A, ids.M);
      addLink(d, ids.M, ids.N);
      addLink(d, ids.N, ids.B);
    });
    const p = edit(project, (d) => deleteMany(d, [ids.M, ids.N])).project;
    expect(Object.values(p.links).map((l) => `${p.tasks[l.source].text}>${p.tasks[l.target].text}`)).toEqual(["A>B"]);
  });
});

describe("group progress", () => {
  it("weights each task by its length, not by count", async () => {
    const { rollupProgress } = await import("./project");
    const { setProgress } = await import("./ops");
    let p = emptyProject();
    let g = "", a = "", b = "", m = "";
    p = edit(p, (d) => {
      g = createTask(d, { parentId: null, start: new Date(2026, 11, 1) });
      a = createTask(d, { parentId: g, start: new Date(2026, 11, 1) });
      b = createTask(d, { parentId: g, start: new Date(2026, 11, 1) });
      m = createTask(d, { parentId: g, start: new Date(2026, 11, 1) });
      d.updateTask(a, { duration: 2 });
      d.updateTask(b, { duration: 8 });
      d.updateTask(m, { duration: 0 }); // a milestone carries no weight
      setProgress(d, a, 1);
      setProgress(d, m, 1);
    }).project;
    expect(rollupProgress(p, g)).toBeCloseTo(0.2); // 2 of 10 days done, not 2 of 3 items
    p = edit(p, (d) => setProgress(d, b, 0.5)).project;
    expect(rollupProgress(p, g)).toBeCloseTo(0.6); // (2 + 4) / 10
  });
});

describe("⋮ + on a group: add as its last task, chained", () => {
  const D2 = (m: number, d: number) => new Date(2026, m - 1, d);
  it("goes in last, gated by the old last task, and takes over what that task gated", async () => {
    const { insertAfter } = await import("./ops");
    let p = emptyProject();
    const ids: Record<string, string> = {};
    p = edit(p, (d) => {
      ids.g = createTask(d, { parentId: null, start: D2(12, 1) });
      ids.a = createTask(d, { parentId: ids.g, start: D2(12, 1) });
      ids.b = createTask(d, { parentId: ids.g, start: D2(12, 1) });
      addLink(d, ids.a, ids.b);
      ids.x = createTask(d, { parentId: null, start: D2(12, 1) }); // next phase's first task
      addLink(d, ids.b, ids.x);
    }).project;
    let res!: { id: string; replaced: unknown[] };
    p = edit(p, (d) => { res = insertAfter(d, ids.g); }).project;
    const n = res.id;
    expect(p.tasks[n].parentId).toBe(ids.g);
    expect(visibleRows(p).map((r) => r.task.id)).toEqual([ids.g, ids.a, ids.b, n, ids.x]);
    const links = Object.values(p.links).map((l) => `${l.source}>${l.target}`);
    expect(links).toContain(`${ids.b}>${n}`); // the old last task gates it
    expect(links).toContain(`${n}>${ids.x}`); // and it gates what that one gated
    expect(links).not.toContain(`${ids.b}>${ids.x}`);
    expect(res.replaced).toHaveLength(1);
    expect(p.tasks[n].start.getTime()).toBe(spanOf(p, ids.b).end.getTime());
    expect(p.tasks[ids.x].start.getTime()).toBeGreaterThanOrEqual(spanOf(p, n).end.getTime()); // pushed along
  });

  it("after a nested group (no links on groups) it just starts where that ends", async () => {
    const { insertAfter } = await import("./ops");
    let p = emptyProject();
    const ids: Record<string, string> = {};
    p = edit(p, (d) => {
      ids.g = createTask(d, { parentId: null, start: D2(12, 1) });
      ids.sub = createTask(d, { parentId: ids.g, start: D2(12, 1) });
      ids.s1 = createTask(d, { parentId: ids.sub, start: D2(12, 1) });
    }).project;
    let res!: { id: string; replaced: unknown[] };
    p = edit(p, (d) => { res = insertAfter(d, ids.g); }).project;
    expect(p.tasks[res.id].parentId).toBe(ids.g);
    expect(Object.keys(p.links)).toHaveLength(0);
    expect(p.tasks[res.id].start.getTime()).toBe(spanOf(p, ids.sub).end.getTime());
  });
});

describe("shiftMany (bulk shift)", () => {
  it("moves several tasks together by the same working days, as one edit", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 1), 2);
      task(d, ids, "B", D(12, 10), 3);
      task(d, ids, "C", D(12, 20), 1);
    });
    const p = edit(project, (d) => shiftMany(d, [ids.A, ids.B], 14)).project;
    expect(span(p, ids.A)).toBe("12/15-12/16");
    expect(span(p, ids.B)).toBe("12/24-12/26");
    expect(span(p, ids.C)).toBe("12/20-12/20"); // not selected
  });

  it("a group brings its tasks, and a task inside a selected group moves once", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "G", D(12, 1), 1);
      task(d, ids, "g1", D(12, 1), 2, "G");
      task(d, ids, "g2", D(12, 5), 2, "G");
    });
    const p = edit(project, (d) => shiftMany(d, [ids.G, ids.g1], 3)).project;
    expect(span(p, ids.g1)).toBe("12/4-12/5");
    expect(span(p, ids.g2)).toBe("12/8-12/9");
  });

  it("steps over days off, in working days", () => {
    setWorkWeek([false, true, true, true, true, true, false]); // Mon–Fri
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 3), 1); // Thu
      task(d, ids, "B", D(12, 4), 1); // Fri
    });
    const p = edit(project, (d) => shiftMany(d, [ids.A, ids.B], 2)).project;
    expect(span(p, ids.A)).toBe("12/7-12/7"); // Thu + 2 working days: Mon
    expect(span(p, ids.B)).toBe("12/8-12/8"); // Fri + 2: Tue
  });

  it("links still rule: earlier stops at a gate outside the selection; later pushes what follows", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "Gate", D(12, 1), 5); // 12/1-12/5
      task(d, ids, "A", D(12, 6), 2);
      task(d, ids, "B", D(12, 8), 2);
      task(d, ids, "Next", D(12, 10), 1);
      addLink(d, ids.Gate, ids.A);
      addLink(d, ids.B, ids.Next);
    });
    let p = edit(project, (d) => shiftMany(d, [ids.A, ids.B], -3)).project;
    expect(span(p, ids.A)).toBe("12/6-12/7"); // held by Gate
    expect(span(p, ids.B)).toBe("12/5-12/6"); // free to move
    p = edit(project, (d) => shiftMany(d, [ids.A, ids.B], 4)).project;
    expect(span(p, ids.B)).toBe("12/12-12/13");
    expect(span(p, ids.Next)).toBe("12/14-12/14"); // pushed
  });

  it("a task held at a gate outside the selection still moves later with the rest", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "Gate", D(12, 1), 5); // 12/1-12/5
      task(d, ids, "SMT", D(12, 2), 2); // placed 12/2, pushed to 12/6 by Gate
      task(d, ids, "Step", D(12, 8), 2);
      addLink(d, ids.Gate, ids.SMT);
      addLink(d, ids.SMT, ids.Step);
    });
    expect(span(project, ids.SMT)).toBe("12/6-12/7");
    let p = edit(project, (d) => shiftMany(d, [ids.SMT, ids.Step], 1)).project;
    expect(span(p, ids.SMT)).toBe("12/7-12/8");
    expect(span(p, ids.Step)).toBe("12/9-12/10");
    p = edit(p, (d) => shiftMany(d, [ids.SMT, ids.Step], 1)).project;
    expect(span(p, ids.SMT)).toBe("12/8-12/9");
  });

  it("dragging a group later moves a task in it that's held by a gate outside", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "Gate", D(12, 1), 5);
      task(d, ids, "G", D(12, 1), 1);
      task(d, ids, "SMT", D(12, 2), 2, "G");
      task(d, ids, "Step", D(12, 8), 2, "G");
      addLink(d, ids.Gate, ids.SMT);
    });
    const p = edit(project, (d) => moveDates(d, ids.G, D(12, 9))).project; // span 12/6 → 12/9: +3
    expect(span(p, ids.SMT)).toBe("12/9-12/10");
    expect(span(p, ids.Step)).toBe("12/11-12/12");
  });

  it("zero does nothing", () => {
    const { project, ids } = build((d, ids) => task(d, ids, "A", D(12, 1), 2));
    const r = edit(project, (d) => shiftMany(d, [ids.A], 0));
    expect(span(r.project, ids.A)).toBe("12/1-12/2");
  });
});

describe("updateLink (edit a dependency)", () => {
  const pair = () =>
    build((d, ids) => {
      task(d, ids, "A", D(12, 1), 5); // 12/1-12/5
      task(d, ids, "B", D(12, 1), 3);
      ids.l = addLink(d, ids.A, ids.B).id!; // B: 12/6-12/8
    });

  it("a lag waits that many working days; lowering it brings the task back", () => {
    const { project, ids } = pair();
    expect(span(project, ids.B)).toBe("12/6-12/8");
    let p = edit(project, (d) => updateLink(d, ids.l, { lag: 2 })).project;
    expect(span(p, ids.B)).toBe("12/8-12/10");
    expect(p.links[ids.l].lag).toBe(2);
    p = edit(p, (d) => updateLink(d, ids.l, { lag: 0 })).project;
    expect(span(p, ids.B)).toBe("12/6-12/8");
  });

  it("a negative lag overlaps the two", () => {
    const { project, ids } = pair();
    const p = edit(project, (d) => updateLink(d, ids.l, { lag: -2 })).project;
    expect(span(p, ids.B)).toBe("12/4-12/6");
  });

  it("changing the kind re-settles the task it gates", () => {
    const { project, ids } = pair();
    let p = edit(project, (d) => updateLink(d, ids.l, { type: SS })).project; // starts with A
    expect(span(p, ids.B)).toBe("12/1-12/3");
    p = edit(p, (d) => updateLink(d, ids.l, { type: FF })).project; // finishes with A
    expect(span(p, ids.B)).toBe("12/3-12/5");
    p = edit(p, (d) => updateLink(d, ids.l, { type: SS, lag: 1 })).project;
    expect(span(p, ids.B)).toBe("12/2-12/4");
  });

  it("a task placed late still follows its edited link earlier", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "A", D(12, 1), 5);
      task(d, ids, "B", D(12, 6), 3); // placed right after A
      ids.l = addLink(d, ids.A, ids.B).id!;
    });
    let p = edit(project, (d) => updateLink(d, ids.l, { lag: -2 })).project;
    expect(span(p, ids.B)).toBe("12/4-12/6");
    p = edit(p, (d) => updateLink(d, ids.l, { lag: 0, type: SS })).project;
    expect(span(p, ids.B)).toBe("12/1-12/3");
  });

  it("no change, or a missing link, does nothing", () => {
    const { project, ids } = pair();
    for (const [id, lag] of [[ids.l, 0], ["nope", 3]] as const) {
      const p = edit(project, (d) => updateLink(d, id, { lag })).project;
      expect(p.links).toEqual(project.links);
      expect(span(p, ids.B)).toBe("12/6-12/8");
    }
  });
});

describe("plannedSpanOf (Planned Start / End columns)", () => {
  it("is where a task was placed, before its links pushed it; a group spans its tasks'", () => {
    const { project, ids } = build((d, ids) => {
      task(d, ids, "Gate", D(12, 1), 5); // 12/1-12/5
      task(d, ids, "G", D(12, 1), 1);
      task(d, ids, "SMT", D(12, 2), 2, "G"); // placed 12/2, pushed to 12/6
      task(d, ids, "Free", D(12, 3), 3, "G");
      addLink(d, ids.Gate, ids.SMT);
    });
    const fmtSpan = (s: { start: Date; end: Date }) => `${fmt(s.start)}-${fmt(new Date(s.end.getTime() - 86_400_000))}`;
    expect(span(project, ids.SMT)).toBe("12/6-12/7");
    expect(fmtSpan(plannedSpanOf(project, ids.SMT))).toBe("12/2-12/3");
    expect(fmtSpan(plannedSpanOf(project, ids.Free))).toBe("12/3-12/5"); // not pushed: same as its span
    expect(fmtSpan(plannedSpanOf(project, ids.G))).toBe("12/2-12/5");
  });
});
