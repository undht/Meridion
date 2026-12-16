import { formatMinutesToTime } from './security';
import { addDays, formatDateKey } from './cleanTime';
import type { WorkspaceState } from './types';

export type PromptTemplateKind =
  | 'goal_breakdown'
  | 'week_schedule'
  | 'holiday_import';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function generateAiPrompt(
  kind: PromptTemplateKind,
  state: WorkspaceState,
  referenceDate = new Date()
): string {
  const today = formatDateKey(referenceDate);
  const routineContext = state.routines
    .filter((r) => r.enabled)
    .map(
      (r) =>
        `- ${r.label}: ${r.daysOfWeek.map((d) => DAY_NAMES[d]).join(', ')} ${formatMinutesToTime(r.startMinute)}-${formatMinutesToTime(r.endMinute)}`
    )
    .join('\n');

  const goalsContext = state.goals
    .filter((g) => !g.archived)
    .map((g) => `- "${g.title}" (id: ${g.id}, target: ${g.targetDate}, color: ${g.color})`)
    .join('\n');

  if (kind === 'goal_breakdown') {
    return `You are helping me plan a project inside Xeonium Personal Execution OS.
Return ONLY valid JSON matching the exact schema below (no markdown prose outside JSON, no extra keys).

Target Goal to break down: [REPLACE WITH YOUR GOAL AND DEADLINE]

Current active goals:
${goalsContext || '- None yet'}

Strict JSON Schema:
{
  "summary": "Short human-readable summary",
  "goals": [
    {
      "title": "Goal Title (max 140 chars)",
      "description": "Concise outcome description",
      "targetDate": "${addDays(today, 30)}",
      "color": "blue",
      "priority": "high",
      "tasks": [
        {
          "title": "Top-level milestone",
          "estimatedMinutes": 90,
          "subtasks": [
            {
              "title": "Actionable sub-task",
              "estimatedMinutes": 45,
              "subtasks": [
                {
                  "title": "Atomic sub-sub-task",
                  "estimatedMinutes": 30
                }
              ]
            }
          ]
        }
      ]
    }
  ]
}

Rules:
- Valid colors: "blue" | "emerald" | "amber" | "violet" | "rose" | "teal".
- Valid priorities: "high" | "medium" | "low".
- "estimatedMinutes" is optional on goals and tasks; omit it unless time budgeting is needed (keep leaf estimates between 15 and 120 when included).
- Do not include unknown keys.`;
  }

  if (kind === 'week_schedule') {
    return `You are scheduling focused goal blocks inside Xeonium Personal Execution OS for the week starting ${today}.
Return ONLY valid JSON matching the exact schema below (no extra keys).

My Sleep Window: Wake ${formatMinutesToTime(state.sleepConfig.wakeMinute)}, Sleep ${formatMinutesToTime(state.sleepConfig.sleepMinute)}.
My Recurring Grey Routine Blocks (DO NOT overlap these unless on a holiday):
${routineContext || '- No recurring routines'}

My Active Goals:
${goalsContext || '- None'}

Strict JSON Schema:
{
  "summary": "Weekly schedule around routine blocks",
  "blocks": [
    {
      "title": "Specific execution block title",
      "date": "${today}",
      "startTime": "07:00",
      "endTime": "08:30",
      "goalTitle": "${state.goals[0]?.title ?? 'Goal Title'}",
      "color": "${state.goals[0]?.color ?? 'blue'}"
    }
  ]
}

Rules:
- Use 24-hour HH:MM format in 15-minute increments (00, 15, 30, 45).
- Never overlap my recurring routine blocks or sleep window.
- Schedule 1–3 focused blocks per day leaving healthy Clean Time margin.`;
  }

  return `Extract all holidays, vacations, or off-days from the text below into Xeonium Personal Execution OS JSON format.
Return ONLY valid JSON matching the exact schema below (no extra keys).

Paste calendar/holiday text here:
[PASTE YOUR HOLIDAY DATES OR SCHOOL/COMPANY CALENDAR TEXT HERE]

Strict JSON Schema:
{
  "summary": "Import holiday exceptions",
  "holidays": [
    {
      "label": "Holiday or break name",
      "startDate": "${today}",
      "endDate": "${addDays(today, 2)}"
    }
  ]
}

Rules:
- Dates MUST be YYYY-MM-DD format.
- endDate must be on or after startDate (omit endDate for single-day holidays).`;
}
