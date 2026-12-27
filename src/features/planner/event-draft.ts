import { spanLabel } from "@/lib/dates";
import {
  eventFields,
  eventKindLabels,
  resolveLocalMinute,
  type EventKind,
  type PlannerEvent,
} from "@/lib/planner";
import { rebase, type When } from "@/lib/planner-series";

/** What the event form holds. Dates and times are local and still unchecked. */
export type Draft = When & {
  title: string;
  kind: string;
  subject_id: string;
  description: string;
  otherDay: boolean;
  repeat: boolean;
  lastDate: string;
};
/** The parts a conflict compares. Dates and times count as one. */
export type DraftField = "title" | "kind" | "when" | "subject_id" | "description";
export type Subjects = { id: string; name: string }[];

export const newDraft = (date: string): Draft => ({
  title: "",
  kind: "class",
  subject_id: "",
  description: "",
  startDate: date,
  startTime: "",
  endDate: "",
  endTime: "",
  otherDay: false,
  repeat: false,
  lastDate: "",
});

export function eventDraft(event: PlannerEvent, timezone: string): Draft {
  const { spansDays, endDate, ...times } = eventFields(
    event.starts_at,
    event.ends_at,
    timezone,
  );
  return {
    ...newDraft(times.startDate),
    ...times,
    endDate: spansDays ? endDate : "",
    otherDay: spansDays,
    title: event.title,
    kind: event.kind,
    subject_id: event.subject_id ?? "",
    description: event.description ?? "",
  };
}

/** Without "Ends on another day" an event ends on its start date. */
export const draftWhen = (draft: Draft): When => ({
  startDate: draft.startDate,
  startTime: draft.startTime,
  endDate: draft.otherDay ? draft.endDate : draft.startDate,
  endTime: draft.endTime,
});

export const draftFields = (draft: Draft): Record<DraftField, string> => {
  const { startDate, startTime, endDate, endTime } = draftWhen(draft);
  return {
    title: draft.title.trim(),
    kind: draft.kind,
    when: `${startDate}T${startTime} ${endDate}T${endTime}`,
    subject_id: draft.subject_id,
    description: draft.description.trim(),
  };
};

/** Keeps the student's changes on top of the newer stored event. */
export function rebaseDraft(opened: Draft, typed: Draft, stored: Draft) {
  const result = rebase(draftFields(opened), draftFields(typed), draftFields(stored));
  const kept = (field: DraftField) => result.kept.includes(field);
  const draft: Draft = {
    ...(kept("when") ? typed : stored),
    title: kept("title") ? typed.title : stored.title,
    kind: kept("kind") ? typed.kind : stored.kind,
    subject_id: kept("subject_id") ? typed.subject_id : stored.subject_id,
    description: kept("description") ? typed.description : stored.description,
  };
  return { ...result, draft };
}

/** One field of a draft in words. */
export function fieldLabel(
  field: DraftField,
  draft: Draft,
  subjects: Subjects,
  timezone: string,
) {
  if (field === "kind") return eventKindLabels[draft.kind as EventKind];
  if (field === "subject_id")
    return subjects.find(({ id }) => id === draft.subject_id)?.name ?? "No subject";
  if (field !== "when") return draft[field] ? `“${draft[field]}”` : "empty";
  const { startDate, startTime, endDate, endTime } = draftWhen(draft);
  const start = resolveLocalMinute(`${startDate}T${startTime}`, timezone);
  const end = resolveLocalMinute(`${endDate}T${endTime}`, timezone);
  return "instant" in start && "instant" in end
    ? spanLabel({ start: start.instant, end: end.instant }, timezone)
    : `${startDate} ${startTime}`;
}
