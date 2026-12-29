import { beforeEach, expect, it, vi } from "vitest";
import { mutateTask } from "@/app/tasks/actions";
import { signedOut } from "@/lib/supabase/errors";

const { taskClient, rpc, revalidate } = vi.hoisted(() => ({
  taskClient: vi.fn(),
  rpc: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/task-data", () => ({
  taskClient,
  taskTimezone: async () => "Asia/Kuala_Lumpur",
}));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));

beforeEach(() => {
  vi.resetAllMocks();
});

function transition() {
  const form = new FormData();
  form.set("operation", "transition");
  form.set("id", "040b0000-0000-4000-8000-000000000021");
  form.set("status", "completed");
  form.set("revision", "3");
  return form;
}

it("denies mutation before any database call when identity is absent", async () => {
  taskClient.mockResolvedValue(null);
  expect(await mutateTask({}, transition())).toEqual({
    retain: true,
    message: signedOut,
  });
  expect(rpc).not.toHaveBeenCalled();
});

it("sends the expected revision to the database and refreshes stale views", async () => {
  taskClient.mockResolvedValue({ client: { rpc }, owner: "fixture-owner" });
  rpc.mockResolvedValue({ error: { code: "40001" } });
  expect((await mutateTask({}, transition())).message).toContain("refreshed");
  expect(rpc).toHaveBeenCalledWith("transition_task", {
    task_id: "040b0000-0000-4000-8000-000000000021",
    expected_revision: 3,
    target_status: "completed",
  });
  expect(revalidate.mock.calls).toEqual([["/tasks"], ["/dashboard"]]);
});

const taskId = "040b0000-0000-4000-8000-000000000021";
const owner = "26135c3a-208d-4441-ac4c-1194d6faeb30";

function taskForm(operation: string, overrides: Record<string, string> = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries({
    operation,
    id: taskId,
    revision: "2",
    title: "Fictional essay",
    description: "",
    priority: "3",
    subject_id: "",
    deadline: "2026-12-18T17:30",
    ...overrides,
  }))
    form.set(name, value);
  return form;
}

function writableClient(result: { data?: unknown; error?: { code: string } | null }) {
  const calls: [string, ...unknown[]][] = [];
  const builder: Record<string, (...args: unknown[]) => unknown> = {};
  for (const method of ["insert", "update", "eq", "is", "select"])
    builder[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      return method === "insert" ? Promise.resolve(result) : builder;
    };
  builder.maybeSingle = () => Promise.resolve(result);
  return { client: { from: () => builder, rpc }, owner, calls };
}

it("rejects malformed identifiers before any database call", async () => {
  taskClient.mockResolvedValue({ client: { rpc }, owner });
  const form = taskForm("remove", { id: "not-a-task" });
  expect((await mutateTask({}, form)).success).toBeUndefined();
  expect(rpc).not.toHaveBeenCalled();
  expect(revalidate).not.toHaveBeenCalled();
});

it("keeps invalid input for correction without writing", async () => {
  const session = writableClient({ error: null });
  taskClient.mockResolvedValue(session);
  const result = await mutateTask({}, taskForm("create", { title: "   " }));
  expect(result.retain).toBe(true);
  expect(result.message).toContain("Check the title");
  expect(session.calls).toEqual([]);
});

it("creates tasks with only approved columns and a UTC deadline", async () => {
  const session = writableClient({ error: null });
  taskClient.mockResolvedValue(session);
  expect(await mutateTask({}, taskForm("create"))).toEqual({
    success: true,
    message: "Task saved.",
  });
  expect(session.calls).toEqual([
    [
      "insert",
      {
        title: "Fictional essay",
        description: null,
        priority: 3,
        subject_id: null,
        due_at: "2026-12-18T09:30:00.000Z",
      },
    ],
  ]);
});

it("scopes edits to the verified owner and expected revision", async () => {
  const session = writableClient({ data: null, error: null });
  taskClient.mockResolvedValue(session);
  const result = await mutateTask({}, taskForm("edit"));
  expect(result.message).toContain("refreshed");
  expect(result.retain).toBeUndefined();
  expect(session.calls).toContainEqual(["eq", "id", taskId]);
  expect(session.calls).toContainEqual(["eq", "owner_id", owner]);
  expect(session.calls).toContainEqual(["eq", "revision", 2]);
  expect(session.calls).toContainEqual(["is", "deleted_at", null]);
});

it("reports a foreign or missing subject without exposing details", async () => {
  const session = writableClient({ error: { code: "23503" } });
  taskClient.mockResolvedValue(session);
  const result = await mutateTask(
    {},
    taskForm("create", { subject_id: "040b0000-0000-4000-8000-000000000099" }),
  );
  expect(result).toEqual({
    retain: true,
    message: "That subject is unavailable. Choose another subject or leave it blank.",
  });
});

it("removes tasks through the ownership-checked database function", async () => {
  taskClient.mockResolvedValue({ client: { rpc }, owner });
  rpc.mockResolvedValue({ error: null });
  expect(await mutateTask({}, taskForm("remove"))).toEqual({
    success: true,
    message: "Task removed.",
  });
  expect(rpc).toHaveBeenCalledWith("remove_task", { task_id: taskId });
});

it("rejects unknown operations and statuses", async () => {
  taskClient.mockResolvedValue({ client: { rpc }, owner });
  expect((await mutateTask({}, taskForm("archive"))).success).toBeUndefined();
  const form = taskForm("transition", { status: "archived" });
  expect((await mutateTask({}, form)).success).toBeUndefined();
  expect(rpc).not.toHaveBeenCalled();
});

// An unreachable database gives an empty code and a gateway error none at all.
it.each(["", undefined, "XX000"])(
  "keeps the text and never reports success when the database fails (%j)",
  async (code) => {
    const error = { code } as { code: string };
    const session = writableClient({ data: null, error });
    taskClient.mockResolvedValue({ ...session, client: { ...session.client, rpc } });
    rpc.mockResolvedValue({ error });
    for (const form of [
      taskForm("create"),
      taskForm("edit"),
      taskForm("remove"),
      transition(),
    ])
      expect(await mutateTask({}, form)).toEqual({
        retain: true,
        message: "Task could not be saved. Try again in a moment.",
      });
    expect(revalidate).not.toHaveBeenCalled();
  },
);
