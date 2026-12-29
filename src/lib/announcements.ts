import type { NavRoute } from "./types";

export const SEEN_BANNERS_KEY = "easyklerp_seen_banners_v1";

export type AnnouncementType = "onboarding" | "feature";

export interface Announcement {
  id: string;
  type: AnnouncementType;
  badge: string;
  text: string;
  startsAt?: string;
  expiresAt?: string;
  ctaLabel?: string;
  targetTab?: NavRoute;
}

export const ANNOUNCEMENTS: readonly Announcement[] = [
  {
    id: "feedback_launch_2026_12",
    type: "feature",
    badge: "New",
    text: "Faculty Feedback is live — submit this semester's feedback for your registered courses and faculty right here.",
    startsAt: "2026-12-29T00:00:00+05:30",
    expiresAt: "2027-01-03T23:59:59+05:30",
    ctaLabel: "Open Feedback",
    targetTab: "feedback",
  },
  {
    id: "welcome_v1",
    type: "onboarding",
    badge: "Welcome",
    text: "Everything in EasyKLERP: TCBR & CRT attendance skip planner, timetable, CGPA calculator with handout credits, faculty feedback, and 8:30 PM Telegram alerts.",
  },
];

export function readSeenBannerIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_BANNERS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === "string" && v.length > 0));
  } catch {
    return new Set();
  }
}

export function markBannerSeen(id: string): void {
  if (!id) return;
  try {
    const seen = readSeenBannerIds();
    seen.add(id);
    localStorage.setItem(SEEN_BANNERS_KEY, JSON.stringify(Array.from(seen)));
  } catch {
    // Storage unavailable
  }
}

function isWithinWindow(item: Announcement, nowMs: number): boolean {
  if (item.startsAt) {
    const startMs = new Date(item.startsAt).getTime();
    if (!Number.isNaN(startMs) && nowMs < startMs) return false;
  }
  if (item.expiresAt) {
    const endMs = new Date(item.expiresAt).getTime();
    if (!Number.isNaN(endMs) && nowMs > endMs) return false;
  }
  return true;
}

/**
 * Select at most ONE eligible unseen banner.
 * Active `feature` announcements take priority over `onboarding`.
 */
export function selectActiveAnnouncement(
  nowMs: number = Date.now(),
  list: readonly Announcement[] = ANNOUNCEMENTS,
  seen: Set<string> = readSeenBannerIds()
): Announcement | null {
  const eligible = list.filter((item) => !seen.has(item.id) && isWithinWindow(item, nowMs));
  if (eligible.length === 0) return null;
  const feature = eligible.find((item) => item.type === "feature");
  return feature ?? eligible[0];
}
