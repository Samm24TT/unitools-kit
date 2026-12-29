"use server";

import { revalidatePath } from "next/cache";
import { subjectName } from "@/lib/subjects";
import { failureCode, signedOut } from "@/lib/supabase/errors";
import { taskClient } from "@/lib/task-data";
import { uuidPattern } from "@/lib/tasks";

export type SubjectActionState = {
  message?: string;
  success?: boolean;
  /** Set when the submitted name should stay in the form. */
  retain?: boolean;
};

const unavailable = {
  message: "This subject changed or is unavailable. The subject list has been refreshed.",
};

export async function mutateSubject(
  _: SubjectActionState,
  form: FormData,
): Promise<SubjectActionState> {
  const operation = form.get("operation");
  const id = form.get("id");
  const errorState = {
    retain: true,
    message: "Subject could not be saved. Try again in a moment.",
  };
  try {
    // Identity comes from verified Auth claims, never from submitted fields.
    const session = await taskClient(true);
    if (!session) return { retain: true, message: signedOut };
    const { client, owner } = session;
    if (operation !== "create" && (typeof id !== "string" || !uuidPattern.test(id)))
      return errorState;
    let code: string | undefined;
    if (operation === "create" || operation === "rename") {
      const name = subjectName(form.get("name"));
      if (!name)
        return {
          retain: true,
          message: "Enter a subject name of 1 to 120 characters.",
        };
      if (operation === "create") {
        code = failureCode((await client.from("subjects").insert({ name })).error);
      } else {
        const { data, error } = await client
          .from("subjects")
          .update({ name })
          .eq("id", id as string)
          .eq("owner_id", owner)
          .select("id")
          .maybeSingle();
        code = failureCode(error) ?? (data ? undefined : "P0002");
      }
    } else if (operation === "remove") {
      // The reviewed database function detaches owned tasks and records the
      // detachment in task history before deleting the subject.
      const { error } = await client.rpc("remove_subject", { subject_id: id as string });
      code = failureCode(error);
    } else return errorState;
    // Refreshing the page now could take the open form, and its text, with it.
    if (code && !["P0002", "23514"].includes(code)) return errorState;
    revalidatePath("/subjects");
    revalidatePath("/tasks");
    revalidatePath("/dashboard");
    if (code === "P0002") return unavailable;
    if (code === "23514") return { retain: true, message: "Enter a valid subject name." };
    return {
      success: true,
      message:
        operation === "remove"
          ? "Subject removed. Its tasks remain in your task list."
          : "Subject saved.",
    };
  } catch {
    return errorState;
  }
}
