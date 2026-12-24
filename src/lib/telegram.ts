import type { AcademicCalendarConfig } from "./academicCalendar";
import type { BootstrapResponse } from "./types";

export interface TelegramStatus {
  configured: boolean;
  connected: boolean;
  paused?: boolean;
  synced_at?: string | null;
  bot_username?: string;
}

export interface TelegramLink {
  url: string;
  command: string;
  bot_username: string;
  expires_in_seconds: number;
}

/**
 * Separate from the other server calls on purpose: a problem with Telegram must never sign the
 * student out or show the ERP as down.
 */
async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/telegram/${path}`, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(typeof data?.detail === "string" ? data.detail : "Telegram could not be reached. Try again.");
  }
  return data as T;
}

/** What the evening message is made of. */
export function telegramSnapshot(data: BootstrapResponse, calendar: AcademicCalendarConfig) {
  return {
    synced_at: data.synced_at || new Date().toISOString(),
    year_id: data.defaults.academic_year_id,
    sem_id: data.defaults.semester_id,
    attendance: data.attendance,
    timetable_weekly: data.timetable?.weekly || {},
    calendar: {
      classworkStart: calendar.classworkStart,
      lastInstructionDay: calendar.lastInstructionDay,
      holidays: calendar.holidays.map(({ name, date, enabled }) => ({ name, date, enabled })),
      exclusions: calendar.exclusions.map((ex) => ({
        name: ex.name,
        startDate: ex.startDate,
        endDate: ex.endDate,
        enabled: ex.enabled,
        appliesTo: ex.appliesTo,
        alongWithClasswork: Boolean(ex.alongWithClasswork),
      })),
    },
    university_id: data.profile_summary?.university_id || undefined,
  };
}
export type TelegramSnapshot = ReturnType<typeof telegramSnapshot>;

export const telegram = {
  status: () => request<TelegramStatus>("status"),
  link: (snapshot: TelegramSnapshot) => request<TelegramLink>("link", "POST", snapshot),
  disconnect: () => request<{ connected: boolean }>("link", "DELETE"),
  sync: (snapshot: TelegramSnapshot) => request<{ synced: boolean }>("sync", "POST", snapshot),
};
