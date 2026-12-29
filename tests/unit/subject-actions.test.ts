import { beforeEach, expect, it, vi } from "vitest";
import { mutateSubject } from "@/app/subjects/actions";
import { signedOut } from "@/lib/supabase/errors";

const { taskClient, rpc, revalidate } = vi.hoisted(() => ({
  taskClient: vi.fn(),
  rpc: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/task-data", () => ({ taskClient }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));

const subjectId = "5ab1ec70-0000-4000-8000-000000000001";
const owner = "26135c3a-208d-4441-ac4c-1194d6faeb30";

beforeEach(() => {
  vi.resetAllMocks();
});

function subjectForm(operation: string, overrides: Record<string, string> = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries({
    operation,
    id: subjectId,
    name: "  Fictional Biology ",
    ...overrides,
  }))
    form.set(name, value);
  return form;
}

function session(result: { data?: unknown; error?: { code: string } | null }) {
  const calls: unknown[][] = [];
  const builder: Record<string, (...args: unknown[]) => unknown> = {};
  for (const method of ["insert", "update", "eq", "select"])
    builder[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      return method === "insert" ? Promise.resolve(result) : builder;
    };
  builder.maybeSingle = () => Promise.resolve(result);
  const from = vi.fn(() => builder);
  return { client: { from, rpc }, owner, calls, from };
}

it("denies changes before any database call without a verified identity", async () => {
  taskClient.mockResolvedValue(null);
  expect(await mutateSubject({}, subjectForm("create"))).toEqual({
    retain: true,
    message: signedOut,
  });
  expect(rpc).not.toHaveBeenCalled();
  expect(revalidate).not.toHaveBeenCalled();
});

it("creates subjects with only the trimmed name", async () => {
  const s = session({ error: null });
  taskClient.mockResolvedValue(s);
  expect(await mutateSubject({}, subjectForm("create"))).toEqual({
    success: true,
    message: "Subject saved.",
  });
  expect(s.from).toHaveBeenCalledWith("subjects");
  expect(s.calls).toEqual([["insert", { name: "Fictional Biology" }]]);
  expect(revalidate.mock.calls).toEqual([["/subjects"], ["/tasks"], ["/dashboard"]]);
});

it("keeps invalid names for correction without writing", async () => {
  const s = session({ error: null });
  taskClient.mockResolvedValue(s);
  for (const name of ["   ", "x".repeat(121)]) {
    const result = await mutateSubject({}, subjectForm("create", { name }));
    expect(result).toEqual({
      retain: true,
      message: "Enter a subject name of 1 to 120 characters.",
    });
  }
  expect(s.calls).toEqual([]);
});

it("scopes renames to the verified owner and reports unavailable subjects", async () => {
  const s = session({ data: null, error: null });
  taskClient.mockResolvedValue(s);
  const result = await mutateSubject({}, subjectForm("rename"));
  expect(result.message).toContain("unavailable");
  expect(s.calls).toEqual([
    ["update", { name: "Fictional Biology" }],
    ["eq", "id", subjectId],
    ["eq", "owner_id", owner],
    ["select", "id"],
  ]);
});

it("rejects malformed identifiers and unknown operations without database calls", async () => {
  const s = session({ error: null });
  taskClient.mockResolvedValue(s);
  for (const form of [
    subjectForm("rename", { id: "not-a-subject" }),
    subjectForm("remove", { id: "" }),
    subjectForm("archive"),
  ])
    expect((await mutateSubject({}, form)).success).toBeUndefined();
  expect(s.calls).toEqual([]);
  expect(rpc).not.toHaveBeenCalled();
});

it("removes subjects through the reviewed detaching database function", async () => {
  taskClient.mockResolvedValue(session({ error: null }));
  rpc.mockResolvedValue({ error: null });
  expect(await mutateSubject({}, subjectForm("remove"))).toEqual({
    success: true,
    message: "Subject removed. Its tasks remain in your task list.",
  });
  expect(rpc).toHaveBeenCalledWith("remove_subject", { subject_id: subjectId });
});

it("reports another account's or a missing subject as unavailable", async () => {
  taskClient.mockResolvedValue(session({ error: null }));
  rpc.mockResolvedValue({ error: { code: "P0002" } });
  expect((await mutateSubject({}, subjectForm("remove"))).message).toBe(
    "This subject changed or is unavailable. The subject list has been refreshed.",
  );
});

// An unreachable database gives an empty code and a gateway error none at all.
it.each(["", undefined, "XX000"])(
  "keeps the name and never reports success when the database fails (%j)",
  async (code) => {
    const error = { code } as { code: string };
    const s = session({ data: null, error });
    taskClient.mockResolvedValue(s);
    rpc.mockResolvedValue({ error });
    for (const operation of ["create", "rename", "remove"])
      expect(await mutateSubject({}, subjectForm(operation))).toEqual({
        retain: true,
        message: "Subject could not be saved. Try again in a moment.",
      });
    expect(revalidate).not.toHaveBeenCalled();
  },
);
