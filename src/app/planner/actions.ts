"use server";

import { revalidatePath } from "next/cache";
import { eventInput } from "@/lib/planner";
import { taskClient, taskTimezone } from "@/lib/task-data";
import { uuidPattern } from "@/lib/tasks";

export type PlannerActionState = {
  message?: string;
  success?: boolean;
  /** Set when the submitted values should stay in the form for correction. */
  retain?: boolean;
};

const stale = {
  message: "This event changed or is unavailable. The planner has been refreshed.",
};

function expectedRevision(form: FormData) {
  const value = form.get("revision");
  const revision = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(revision) && revision >= 1 ? revision : null;
}

export async function mutatePlannerEvent(
  _: PlannerActionState,
  form: FormData,
): Promise<PlannerActionState> {
  const operation = form.get("operation");
  const id = form.get("id");
  const errorState = {
    message: "Event could not be saved. Reload the planner and try again.",
  };
  try {
    // Identity comes from verified Auth claims, never from submitted fields.
    const session = await taskClient(true);
    if (!session) return { message: "Sign in to change planner events." };
    const { client, owner } = session;
    if (operation !== "create" && operation !== "edit" && operation !== "remove")
      return errorState;
    const revision = expectedRevision(form);
    if (
      operation !== "create" &&
      (typeof id !== "string" || !uuidPattern.test(id) || !revision)
    )
      return errorState;
    let code: string | undefined;
    if (operation === "remove") {
      const { data, error } = await client
        .from("planner_events")
        .delete()
        .eq("id", id as string)
        .eq("owner_id", owner)
        .eq("revision", revision as number)
        .select("id");
      code = error?.code ?? (data?.length ? undefined : "stale");
    } else {
      const input = eventInput(form, await taskTimezone(session));
      if ("error" in input) return { retain: true, message: input.error };
      // Explicit allowlist: generated types list managed columns, but only these
      // editable fields are ever sent.
      const { kind, title, description, subject_id, starts_at, ends_at } = input.values;
      const values = { kind, title, description, subject_id, starts_at, ends_at };
      if (operation === "create") {
        code = (await client.from("planner_events").insert(values)).error?.code;
      } else {
        const { data, error } = await client
          .from("planner_events")
          .update(values)
          .eq("id", id as string)
          .eq("owner_id", owner)
          .eq("revision", revision as number)
          .select("id")
          .maybeSingle();
        code = error?.code ?? (data ? undefined : "stale");
      }
    }
    revalidatePath("/planner");
    if (code === "stale") return stale;
    if (code === "23503")
      return {
        retain: true,
        message: "That subject is unavailable. Choose another subject or leave it blank.",
      };
    if (code === "23514" || code === "22008")
      return {
        retain: true,
        message: "Check the title, type and times, then try again.",
      };
    if (code) return errorState;
    return {
      success: true,
      message: operation === "remove" ? "Event removed." : "Event saved.",
    };
  } catch {
    return errorState;
  }
}
