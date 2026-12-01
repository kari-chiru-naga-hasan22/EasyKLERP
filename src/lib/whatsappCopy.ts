import { getSlotTimeRange } from "./periodTimings";
import type { CgpaResponse, TimetableSlot } from "./types";

export function formatTodayTimetableWhatsApp(
  dayLabel: string,
  slots: TimetableSlot[]
): string {
  if (!slots || slots.length === 0) {
    return `*KL Timetable — ${dayLabel}*\nNo classes scheduled.`;
  }
  const sorted = [...slots].sort(
    (a, b) => getSlotTimeRange(a).startMin - getSlotTimeRange(b).startMin
  );
  const lines = sorted.map((s) => {
    const { startTime, endTime } = getSlotTimeRange(s);
    const ltps = s.ltps ? `(${s.ltps})` : "";
    const room = s.room ? ` · Room ${s.room}` : "";
    return `• *${startTime}–${endTime}* | ${s.course_code} ${ltps}${room}`;
  });
  return `*KL Timetable — ${dayLabel}*\n${lines.join("\n")}\n\n_via EasyKLERP_`;
}

export function formatSeatingWhatsApp(row: Record<string, any>): string {
  const code = row.course_code || row["Course Code"] || row["col_6"] || "—";
  const name = row.course_name || row["Course Name"] || "";
  const date = row.exam_date || row["Exam Date"] || row["Date"] || row["col_2"] || "—";
  const slot = row.slot || row["Exam Slot"] || row["Session"] || row["col_4"] || "—";
  const examType = row.exam_type || row["Exam Type"] || row["col_3"] || "Exam";
  const room = row.room_no || row["Room No"] || row["Room"] || row["col_7"] || "—";
  const seat = row.seat_no || row["Seat No"] || row["Bench"] || "";

  return [
    `*KL Exam Seating*`,
    `Course: *${code}*${name ? ` — ${name}` : ""}`,
    `Date: *${date}*`,
    `Slot: ${slot}`,
    `Exam: ${examType}`,
    `Room: *${room}*${seat ? ` (Seat: ${seat})` : ""}`,
    ``,
    `_via EasyKLERP_`,
  ].join("\n");
}

export function formatResultsCgpaWhatsApp(options: {
  title?: string;
  sgpa?: string | number | null;
  cgpa?: number | null;
  endResults?: Record<string, any>[];
  cgpaData?: CgpaResponse | null;
}): string {
  const header = `*${options.title || "KL Academic Summary"}*`;
  const metrics: string[] = [];
  if (options.sgpa !== undefined && options.sgpa !== null && options.sgpa !== "") {
    metrics.push(`SGPA: *${options.sgpa}*`);
  }
  if (options.cgpa !== undefined && options.cgpa !== null) {
    metrics.push(`CGPA: *${Number(options.cgpa).toFixed(2)}*`);
  }

  const lines: string[] = [];
  if (options.endResults && options.endResults.length > 0) {
    for (const r of options.endResults) {
      const code = r.course_code || r["Course Code"] || "";
      const intM = r.internal_marks ?? r["Internal"] ?? "—";
      const extM = r.external_marks ?? r["External"] ?? "—";
      const totM = r.total_marks ?? r["Total"] ?? "—";
      const grade = r.grade || r["Grade"] || "—";
      lines.push(`• *${code}*: ${intM} + ${extM} = *${totM}* (${grade})`);
    }
  } else if (options.cgpaData?.courses?.length) {
    for (const c of options.cgpaData.courses.slice(0, 12)) {
      const hasMarks =
        c.internal_marks !== undefined &&
        c.internal_marks !== null &&
        c.external_marks !== undefined &&
        c.external_marks !== null;
      if (hasMarks) {
        lines.push(
          `• *${c.course_code}*: ${c.internal_marks} + ${c.external_marks} = *${c.total_marks ?? "—"}* (${c.grade})`
        );
      } else {
        lines.push(`• *${c.course_code}*: Grade *${c.grade}* (${c.credits} cr)`);
      }
    }
  }

  return [header, metrics.join(" · "), "", ...lines, "", "_via EasyKLERP_"]
    .filter((l, i, arr) => !(l === "" && arr[i - 1] === ""))
    .join("\n");
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
