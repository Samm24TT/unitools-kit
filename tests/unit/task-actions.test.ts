import { beforeEach, expect, it, vi } from "vitest";
import { mutateTask } from "@/app/tasks/actions";

const { taskClient, rpc, revalidate } = vi.hoisted(() => ({
  taskClient: vi.fn(),
  rpc: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/task-data", () => ({ taskClient }));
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
    message: "Sign in to change tasks.",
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
