import { beforeEach, expect, it, vi } from "vitest";
import { mutatePlannerEvent } from "@/app/planner/actions";

const { taskClient, revalidate } = vi.hoisted(() => ({
  taskClient: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/task-data", () => ({
  taskClient,
  taskTimezone: async () => "Asia/Kuala_Lumpur",
}));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));

const eventId = "0c3e0000-0000-4000-8000-000000000031";
const owner = "26135c3a-208d-4441-ac4c-1194d6faeb30";

beforeEach(() => {
  vi.resetAllMocks();
});

function eventForm(operation: string, overrides: Record<string, string> = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries({
    operation,
    id: eventId,
    revision: "3",
    title: "Fictional lecture",
    kind: "study",
    description: "",
    subject_id: "",
    starts_at: "2026-12-14T09:00",
    ends_at: "2026-12-14T10:30",
    ...overrides,
  }))
    form.set(name, value);
  return form;
}

function session(result: { data?: unknown; error?: { code: string } | null }) {
  const calls: unknown[][] = [];
  const builder: Record<string, (...args: unknown[]) => unknown> = {};
  for (const method of ["insert", "update", "delete", "eq", "select"])
    builder[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      if (method === "insert") return Promise.resolve(result);
      // A delete followed by select resolves with the selected rows.
      if (method === "select" && calls.some(([name]) => name === "delete"))
        return Promise.resolve(result);
      return builder;
    };
  builder.maybeSingle = () => Promise.resolve(result);
  const from = vi.fn(() => builder);
  return { client: { from }, owner, calls, from };
}

it("denies changes without a verified identity", async () => {
  taskClient.mockResolvedValue(null);
  expect(await mutatePlannerEvent({}, eventForm("create"))).toEqual({
    message: "Sign in to change planner events.",
  });
  expect(revalidate).not.toHaveBeenCalled();
});

it("creates events with only the allowlisted fields and UTC instants", async () => {
  const s = session({ error: null });
  taskClient.mockResolvedValue(s);
  const form = eventForm("create", { owner_id: "9d7c0000-0000-4000-8000-0000000000b2" });
  form.set("revision", "42");
  form.set("created_at", "2000-01-01T00:00:00Z");
  expect(await mutatePlannerEvent({}, form)).toEqual({
    success: true,
    message: "Event saved.",
  });
  expect(s.from).toHaveBeenCalledWith("planner_events");
  expect(s.calls).toEqual([
    [
      "insert",
      {
        kind: "study",
        title: "Fictional lecture",
        description: null,
        subject_id: null,
        starts_at: "2026-12-14T01:00:00.000Z",
        ends_at: "2026-12-14T02:30:00.000Z",
      },
    ],
  ]);
  expect(revalidate).toHaveBeenCalledWith("/planner");
});

it("keeps invalid input for correction without writing", async () => {
  const s = session({ error: null });
  taskClient.mockResolvedValue(s);
  const result = await mutatePlannerEvent(
    {},
    eventForm("create", { starts_at: "2026-12-14T09:00", ends_at: "2026-12-21T09:01" }),
  );
  expect(result).toEqual({
    retain: true,
    message: "An event can last at most 7 days (168 hours).",
  });
  expect(s.calls).toEqual([]);
});

it("scopes edits to the verified owner, id and expected revision", async () => {
  const s = session({ data: { id: eventId }, error: null });
  taskClient.mockResolvedValue(s);
  expect((await mutatePlannerEvent({}, eventForm("edit"))).success).toBe(true);
  expect(s.calls.slice(1)).toEqual([
    ["eq", "id", eventId],
    ["eq", "owner_id", owner],
    ["eq", "revision", 3],
    ["select", "id"],
  ]);
});

it("reports stale or foreign edits without overwriting", async () => {
  taskClient.mockResolvedValue(session({ data: null, error: null }));
  expect(await mutatePlannerEvent({}, eventForm("edit"))).toEqual({
    message: "This event changed or is unavailable. The planner has been refreshed.",
  });
});

it("scopes removals to the verified owner, id and expected revision", async () => {
  const s = session({ data: [{ id: eventId }], error: null });
  taskClient.mockResolvedValue(s);
  expect(await mutatePlannerEvent({}, eventForm("remove"))).toEqual({
    success: true,
    message: "Event removed.",
  });
  expect(s.calls).toEqual([
    ["delete"],
    ["eq", "id", eventId],
    ["eq", "owner_id", owner],
    ["eq", "revision", 3],
    ["select", "id"],
  ]);
});

it("reports a stale removal when no row matches", async () => {
  taskClient.mockResolvedValue(session({ data: [], error: null }));
  expect((await mutatePlannerEvent({}, eventForm("remove"))).message).toContain(
    "changed",
  );
});

it("rejects malformed identifiers, revisions and operations before writing", async () => {
  const s = session({ error: null });
  taskClient.mockResolvedValue(s);
  for (const form of [
    eventForm("edit", { id: "not-an-event" }),
    eventForm("edit", { revision: "0" }),
    eventForm("remove", { revision: "1.5" }),
    eventForm("remove", { revision: "" }),
    eventForm("archive"),
  ])
    expect((await mutatePlannerEvent({}, form)).success).toBeUndefined();
  expect(s.calls).toEqual([]);
});

it("reports another account's or a missing subject as unavailable", async () => {
  taskClient.mockResolvedValue(session({ error: { code: "23503" } }));
  expect(
    await mutatePlannerEvent(
      {},
      eventForm("create", { subject_id: "5ab1ec70-0000-4000-8000-0000000000f0" }),
    ),
  ).toEqual({
    retain: true,
    message: "That subject is unavailable. Choose another subject or leave it blank.",
  });
});
