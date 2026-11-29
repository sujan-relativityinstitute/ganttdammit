import { describe, expect, it } from "vitest";
import { taskColors } from "./colors";
import { createTask, pasteTasks, copyTasks } from "../model/ops";
import { edit, emptyProject, type Draft } from "../model/project";

const mk = (d: Draft, ids: Record<string, string>, name: string, parent?: string) => {
  ids[name] = createTask(d, { parentId: parent ? ids[parent] : null });
  d.updateTask(ids[name], { text: name });
};

describe("colour by group", () => {
  it("every group, nested too, gets its own colour; tasks take their group's", () => {
    const ids: Record<string, string> = {};
    const { project } = edit(emptyProject(), (d) => {
      mk(d, ids, "Phase 1"); mk(d, ids, "a", "Phase 1");
      mk(d, ids, "Phase 2"); mk(d, ids, "b", "Phase 2");
      mk(d, ids, "Sub A", "Phase 2"); mk(d, ids, "c", "Sub A");
      mk(d, ids, "Sub B", "Phase 2"); mk(d, ids, "e", "Sub B");
      mk(d, ids, "loose");
    });
    const c = taskColors(project);
    const g = (n: string) => c.get(ids[n]);
    expect(new Set([g("Phase 1"), g("Phase 2"), g("Sub A"), g("Sub B")]).size).toBe(4);
    expect(g("a")).toBe(g("Phase 1"));
    expect(g("b")).toBe(g("Phase 2"));
    expect(g("c")).toBe(g("Sub A"));
    expect(g("e")).toBe(g("Sub B"));
    expect(g("Sub A")).not.toBe(g("Phase 2"));
    expect(g("loose")).toBe("blue");
  });
  it("a pasted group gets a colour of its own, and a pasted task takes its new group's", () => {
    const ids: Record<string, string> = {};
    const { project } = edit(emptyProject(), (d) => {
      mk(d, ids, "P1"); mk(d, ids, "x", "P1");
      mk(d, ids, "P2"); mk(d, ids, "y", "P2");
      d.updateTask(ids.x, { color: "red" });
    });
    let roots: string[] = [];
    const p = edit(project, (d) => (roots = pasteTasks(d, copyTasks(project, [ids.P1]), ids.P2))).project;
    const c = taskColors(p);
    expect(c.get(roots[0])).not.toBe(c.get(ids.P1));
    const q = edit(project, (d) => (roots = pasteTasks(d, copyTasks(project, [ids.x]), ids.y))).project;
    expect(taskColors(q).get(roots[0])).toBe(taskColors(q).get(ids.P2)); // the hand-picked red doesn't come along
  });
});

describe("colour by group, deep nesting", () => {
  it("four levels: every group differs from the one it sits in, and from its sibling groups", () => {
    const ids: Record<string, string> = {};
    const { project } = edit(emptyProject(), (d) => {
      mk(d, ids, "L1");
      mk(d, ids, "L2a", "L1"); mk(d, ids, "L2b", "L1");
      mk(d, ids, "L3", "L2a"); mk(d, ids, "L4", "L3"); mk(d, ids, "leaf", "L4");
      mk(d, ids, "t2b", "L2b");
    });
    const c = taskColors(project);
    const g = (n: string) => c.get(ids[n])!;
    expect(g("L2a")).not.toBe(g("L1"));
    expect(g("L3")).not.toBe(g("L2a"));
    expect(g("L4")).not.toBe(g("L3"));
    expect(g("L2b")).not.toBe(g("L2a"));
    expect(g("L2b")).not.toBe(g("L1"));
    expect(g("leaf")).toBe(g("L4"));
    expect(g("t2b")).toBe(g("L2b"));
  });
});
