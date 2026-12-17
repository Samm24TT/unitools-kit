import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { updateWeeklyEmail } from "@/app/settings/actions";

const { taskClient, revalidate } = vi.hoisted(() => ({
  taskClient: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/task-data", () => ({ taskClient }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));

const owner = "26135c3a-208d-4441-ac4c-1194d6faeb30";
const otherOwner = "9d7c0000-0000-4000-8000-0000000000b2";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("WEEKLY_EMAIL_DELIVERY", "enabled");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

function session(result: { data?: unknown; error?: { code: string } | null }) {
  const calls: unknown[][] = [];
  const builder: Record<string, (...args: unknown[]) => unknown> = {};
  for (const method of ["update", "eq", "select"])
    builder[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    };
  builder.maybeSingle = () => Promise.resolve(result);
  const from = vi.fn(() => builder);
  return { client: { from }, owner, calls, from };
}

it("denies changes without a verified identity", async () => {
  taskClient.mockResolvedValue(null);
  expect(await updateWeeklyEmail({}, form({ weekly_email: "off" }))).toEqual({
    message: "Sign in to change your settings.",
  });
});

it("writes only the preference for the verified owner, ignoring submitted owners", async () => {
  const verified = session({ data: { weekly_email_enabled: true } });
  taskClient.mockResolvedValue(verified);
  const state = await updateWeeklyEmail(
    {},
    form({
      weekly_email: "on",
      owner_id: otherOwner,
      user_id: otherOwner,
      weekly_email_consented_at: "2020-01-01",
    }),
  );
  expect(state).toEqual({ success: true, message: "Weekly emails turned on." });
  expect(taskClient).toHaveBeenCalledWith(true);
  expect(verified.from).toHaveBeenCalledWith("profiles");
  expect(verified.calls).toEqual([
    ["update", { weekly_email_enabled: true }],
    ["eq", "user_id", owner],
    ["select", "weekly_email_enabled"],
  ]);
  expect(revalidate).toHaveBeenCalledWith("/settings");
  expect(revalidate).toHaveBeenCalledWith("/reports");
});

it("refuses to opt in while delivery is not configured, without writing", async () => {
  vi.stubEnv("WEEKLY_EMAIL_DELIVERY", "");
  const verified = session({ data: { weekly_email_enabled: true } });
  taskClient.mockResolvedValue(verified);
  const state = await updateWeeklyEmail({}, form({ weekly_email: "on" }));
  expect(state.success).toBeUndefined();
  expect(state.message).toContain("cannot be turned on until email delivery is set up");
  expect(verified.from).not.toHaveBeenCalled();
});

it("always allows opting out, even while delivery is not configured", async () => {
  vi.stubEnv("WEEKLY_EMAIL_DELIVERY", "");
  const verified = session({ data: { weekly_email_enabled: false } });
  taskClient.mockResolvedValue(verified);
  expect(await updateWeeklyEmail({}, form({ weekly_email: "off" }))).toEqual({
    success: true,
    message: "Weekly emails turned off.",
  });
  expect(verified.calls[0]).toEqual(["update", { weekly_email_enabled: false }]);
});

it("reports failures without claiming success", async () => {
  const failure = {
    message: "Your email preference could not be saved. Please try again.",
  };
  taskClient.mockResolvedValue(session({ error: { code: "XX000" } }));
  expect(await updateWeeklyEmail({}, form({ weekly_email: "off" }))).toEqual(failure);
  // No row came back: the profile is inactive or not the caller's.
  taskClient.mockResolvedValue(session({ data: null }));
  expect(await updateWeeklyEmail({}, form({ weekly_email: "off" }))).toEqual(failure);
  taskClient.mockRejectedValue(new Error("network"));
  expect(await updateWeeklyEmail({}, form({ weekly_email: "off" }))).toEqual(failure);
  expect(revalidate).not.toHaveBeenCalled();
});

it("rejects anything other than an on or off request", async () => {
  for (const value of ["", "true", "yes"]) {
    const verified = session({ data: { weekly_email_enabled: true } });
    taskClient.mockResolvedValue(verified);
    expect(
      (await updateWeeklyEmail({}, form({ weekly_email: value }))).success,
    ).toBeUndefined();
    expect(verified.from).not.toHaveBeenCalled();
  }
});
