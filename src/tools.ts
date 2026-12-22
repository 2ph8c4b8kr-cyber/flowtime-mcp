import { z } from "zod";
const day = z.iso.date(),
  time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const id = z.uuid(),
  ids = z
    .array(id)
    .min(1)
    .max(30)
    .refine((a) => new Set(a.map((s) => s.toLowerCase())).size === a.length);
const text = z.string().trim().min(1).max(500),
  offset = z.int().min(0).optional();
const page = {
  offset,
  limit: z.int().min(1).max(100).optional(),
  completed: z.boolean().optional(),
};
const range = { from: day, to: day };
const fields = {
  title: text.optional(),
  day: day.nullable().optional(),
  start: time.nullable().optional(),
  duration_minutes: z.int().min(1).max(10080).optional(),
  list_name: text.optional(),
  is_locked: z.boolean().optional(),
  reminder_minutes: z.int().min(0).max(10080).optional(),
  location: z
    .strictObject({
      name: text,
      address: z.string().max(500),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .nullable()
    .optional(),
};
const item = z.strictObject({
  ...fields,
  title: text,
  day: day.nullable(),
  notes: z.string().max(20000).optional(),
});
const edit = {
  text: z.string().min(1).max(20000).optional(),
  match: text.optional(),
  index: z.int().positive().optional(),
};
const notes = z.strictObject({
  ...edit,
  op: z.enum([
    "append",
    "replace_text",
    "delete_text",
    "delete_paragraph",
    "clear_notes",
    "replace_notes",
  ]),
});
const checks = z.strictObject({
  ...edit,
  op: z.enum([
    "add_subtask",
    "rename_subtask",
    "complete_subtask",
    "reopen_subtask",
    "delete_subtask",
    "clear_completed",
    "clear_subtasks",
  ]),
});
const change_id = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);
const mutation = {
  request_id: change_id.describe(
    "New unique ID per action. Reuse only for identical retries.",
  ),
};
export type Tool = { description: string; schema: z.ZodObject; write: boolean };
export const tools = new Map<string, Tool>();
function define(
  name: string,
  description: string,
  shape: z.ZodRawShape = {},
  write = false,
) {
  tools.set(name, {
    description,
    schema: z.strictObject(write ? { ...mutation, ...shape } : shape),
    write,
  });
}
define(
  "get_capabilities",
  "Start here. Read current permissions, date, timezone and available lists.",
);
define(
  "list_tasks",
  "Tasks in an inclusive date range, including overnight overlap. Local dates and HH:mm.",
  { ...range, ...page },
);
define("get_today_schedule", "Today’s FlowTime tasks.", page);
define("get_inbox", "Unscheduled inbox tasks.", page);
define(
  "search_tasks",
  "Find by title or list. Also searches notes if granted.",
  { keyword: text, ...page },
);
define(
  "get_task",
  "Task metadata plus Markdown notes/checklists and place if granted. Offset pages through long notes.",
  { task_id: id, offset },
);
define(
  "get_free_time",
  "Free intervals between local times on a day. Check scope in result.",
  { day, start_time: time, end_time: time },
);
define(
  "create_tasks",
  "Create up to 30 tasks. Set day=null for inbox. Use Markdown - [ ] for checklists. Use only known coordinates.",
  { items: z.array(item).min(1).max(30) },
  true,
);
define(
  "update_task",
  "Edit one occurrence. Null clears start, day (inbox), or location. Reminder 0 cancels.",
  { task_id: id, ...fields },
  true,
);
define(
  "move_tasks",
  "Move to date, preserving local time unless clear_start=true.",
  { task_ids: ids, target_day: day, clear_start: z.boolean().optional() },
  true,
);
define(
  "move_to_inbox",
  "Clear date and start for selected tasks.",
  { task_ids: ids },
  true,
);
define(
  "complete_task",
  "Set completion state.",
  { task_id: id, completed: z.boolean() },
  true,
);
define(
  "delete_tasks",
  "Move tasks to trash. Requires separate permission and human confirmation.",
  { task_ids: ids },
  true,
);
define(
  "update_notes",
  "Edit plain notes, keeping checklist rows. Use exact match for text edits or 1-based paragraph index.",
  { task_id: id, note_edits: z.array(notes).min(1).max(30) },
  true,
);
define(
  "update_subtasks",
  "Edit checklist rows by original 1-based index or unique match. text is new content.",
  { task_id: id, note_edits: z.array(checks).min(1).max(30) },
  true,
);
define(
  "auto_schedule",
  "Schedule unlocked pending tasks in order. Ask for start, end and gap if missing.",
  {
    task_ids: ids,
    day,
    start_time: time,
    end_time: time,
    buffer_minutes: z.int().min(0).max(120),
  },
  true,
);
define("get_focus_status", "Read current timer state.");
define(
  "get_focus_statistics",
  "Finished focus records overlapping inclusive local dates, excluding pauses.",
  range,
);
define(
  "start_focus",
  "Start focus, optionally bound to a task.",
  { task_id: id.optional(), minutes: z.int().min(1).max(180) },
  true,
);
for (const op of ["pause", "resume", "stop"])
  define(op + "_focus", op + " the active timer.", {}, true);
define(
  "get_change_status",
  "Look up a recent request in the current desktop session.",
  { change_id },
);
define(
  "undo_changes",
  "Undo the last task mutation if still current. Not for timer controls.",
  { change_id },
  true,
);
define(
  "preview_changes",
  "Dry run a task tool. Supply its arguments including request_id. Nothing is applied. To apply call the actual tool.",
  { operation: text, arguments: z.record(z.string(), z.unknown()) },
);
export function command(name: string, input: unknown) {
  const dry = name === "preview_changes";
  if (dry) {
    const spec = tools.get(name)!.schema.parse(input);
    name = String(spec.operation);
    input = spec.arguments;
    if (
      !tools.get(name)?.write ||
      name.endsWith("_focus") ||
      name === "undo_changes"
    )
      throw Error("Expected a task mutation");
  }
  const tool = tools.get(name);
  if (!tool) throw Error("Unknown tool");
  const args = tool.schema.parse(input);
  if (
    (args.from && String(args.from) > String(args.to)) ||
    (args.start_time && String(args.start_time) >= String(args.end_time))
  )
    throw Error("Invalid range");
  return { name, args, dry };
}
