"use server";

import { revalidatePath } from "next/cache";
import { taskClient, taskTimezone } from "@/lib/task-data";
import { statuses, taskInput, uuidPattern } from "@/lib/tasks";

export type TaskActionState = {
  message?: string;
  success?: boolean;
  /** Set when the submitted values should stay in the form for correction. */
  retain?: boolean;
};

export async function mutateTask(
  _: TaskActionState,
  form: FormData,
): Promise<TaskActionState> {
  const operation = form.get("operation");
  const id = form.get("id");
  const revision = Number(form.get("revision"));
  const errorState = {
    message: "Task could not be saved. Reload the workspace and try again.",
  };
  try {
    const session = await taskClient(true);
    if (!session) return { message: "Sign in to change tasks." };
    const { client, owner } = session;
    if (operation !== "create" && (typeof id !== "string" || !uuidPattern.test(id)))
      return errorState;
    let code: string | undefined;
    if (operation === "create" || operation === "edit") {
      const values = taskInput(form, await taskTimezone(session));
      if (!values)
        return {
          retain: true,
          message:
            "Check the title, priority, subject and deadline. Choose an unambiguous local time.",
        };
      if (operation === "create") {
        code = (await client.from("tasks").insert(values)).error?.code;
      } else {
        if (typeof id !== "string" || !Number.isSafeInteger(revision) || revision < 1)
          return errorState;
        const { data, error } = await client
          .from("tasks")
          .update(values)
          .eq("id", id)
          .eq("owner_id", owner)
          .eq("revision", revision)
          .is("deleted_at", null)
          .select("id")
          .maybeSingle();
        code = error?.code ?? (data ? undefined : "40001");
      }
    } else if (operation === "transition" && typeof id === "string") {
      const status = form.get("status");
      if (
        !Number.isSafeInteger(revision) ||
        revision < 1 ||
        !statuses.some((value) => value === status) ||
        typeof status !== "string"
      )
        return errorState;
      code = (
        await client.rpc("transition_task", {
          task_id: id,
          expected_revision: revision,
          target_status: status,
        })
      ).error?.code;
    } else if (operation === "remove" && typeof id === "string") {
      code = (await client.rpc("remove_task", { task_id: id })).error?.code;
    } else return errorState;
    revalidatePath("/tasks");
    revalidatePath("/dashboard");
    if (code === "40001" || code === "P0002")
      return {
        message: "This task changed or is unavailable. The task list has been refreshed.",
      };
    if (code === "23503")
      return {
        retain: true,
        message: "That subject is unavailable. Choose another subject or leave it blank.",
      };
    return code
      ? errorState
      : {
          success: true,
          message: operation === "remove" ? "Task removed." : "Task saved.",
        };
  } catch {
    return errorState;
  }
}
