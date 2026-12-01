export type WrappedFormat = "story" | "portrait";

export interface WrappedPosterData {
  academicYear: string;
  semester: string;
  studentName: string;
  universityId: string;
  hideIdentity: boolean;
  cgpa: number | null;
  sgpa: number | null;
  topSubjectCode: string;
  topSubjectName: string;
  topSubjectMeta: string;
  overallAttendancePct: number;
  totalAttendedHours: number;
  totalConductedHours: number;
  condonationSavedInr: number;
  condonationStatus?: "none" | "saved" | "at_risk" | "detention";
  safeSubjects: number;
  totalSubjects: number;
  vibeTag: string;
  accentHex: string;
  brassHex?: string;
}

export function deriveStudentVibeTag(
  cgpa: number | null,
  overallPct: number,
  safeSubjects: number,
  totalSubjects: number
): string {
  if (totalSubjects > 0 && safeSubjects === totalSubjects && (cgpa ?? 0) >= 8.5) {
    return "Distinction Pace · All Safe";
  }
  if (totalSubjects > 0 && safeSubjects === totalSubjects && overallPct >= 85 && overallPct <= 89) {
    return "Safe-Zone Strategist";
  }
  if (overallPct >= 90) {
    return "Attendance Fortress";
  }
  if ((cgpa ?? 0) >= 8.0) {
    return "Distinction Pace";
  }
  if (overallPct >= 75 && overallPct < 85) {
    return "Clutch Survivor";
  }
  return "Semester Grinder";
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function renderWrappedPosterCanvas(
  canvas: HTMLCanvasElement,
  data: WrappedPosterData,
  format: WrappedFormat
): Promise<void> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font readiness errors
    }
  }

  const width = 1080;
  const height = format === "story" ? 1920 : 1350;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const accent = data.accentHex || "#2FB379";
  const brass = data.brassHex || "#E5A93C";
  const bg = "#0B0D0C";
  const cardBg = "#121614";
  const cardBg2 = "#191F1C";
  const chalk = "#F4F1EA";
  const muted = "#9AA19B";
  const faint = "#636B65";
  const hairline = "rgba(244, 241, 234, 0.11)";

  // 1. Base background
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural dot grid
  ctx.fillStyle = "rgba(244, 241, 234, 0.065)";
  for (let gx = 40; gx < width; gx += 32) {
    for (let gy = 40; gy < height; gy += 32) {
      ctx.fillRect(gx, gy, 2, 2);
    }
  }

  // Top radial studio glow
  const glow = ctx.createRadialGradient(width * 0.5, 160, 20, width * 0.5, 160, 640);
  glow.addColorStop(0, `${accent}33`);
  glow.addColorStop(1, "rgba(11, 13, 12, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, 860);

  const padX = 72;
  const contentW = width - padX * 2;
  let y = format === "story" ? 110 : 72;

  // 2. Top Kicker + Term Pill
  ctx.fillStyle = accent;
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText("EASYKLERP // SEMESTER WRAPPED", padX, y);

  // Term badge on right
  const termText = `${data.academicYear} · ${data.semester}`.toUpperCase();
  ctx.font = '600 20px "JetBrains Mono", monospace';
  const termMetrics = ctx.measureText(termText);
  const pillW = termMetrics.width + 36;
  drawRoundedRect(ctx, width - padX - pillW, y - 28, pillW, 42, 10);
  ctx.fillStyle = cardBg2;
  ctx.fill();
  ctx.strokeStyle = hairline;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = chalk;
  ctx.fillText(termText, width - padX - pillW + 18, y);

  y += format === "story" ? 74 : 52;

  // 3. Identity + Vibe Tag
  ctx.fillStyle = chalk;
  ctx.font = '700 56px "Space Grotesk", "Plus Jakarta Sans", sans-serif';
  const displayName = data.hideIdentity
    ? "KL University Student"
    : data.studentName || "KL University Student";
  ctx.fillText(displayName.slice(0, 26), padX, y);

  y += 42;
  ctx.fillStyle = muted;
  ctx.font = '500 24px "JetBrains Mono", monospace';
  const idText = data.hideIdentity
    ? "IDENTITY HIDDEN · PRIVACY MODE"
    : data.universityId || "KL UNIVERSITY";
  ctx.fillText(idText, padX, y);

  y += 34;
  // Vibe Pill
  ctx.font = '700 22px "JetBrains Mono", monospace';
  const vibeLabel = `VIBE // ${data.vibeTag.toUpperCase()}`;
  const vibeW = ctx.measureText(vibeLabel).width + 40;
  drawRoundedRect(ctx, padX, y, vibeW, 46, 23);
  ctx.fillStyle = `${accent}22`;
  ctx.fill();
  ctx.strokeStyle = `${accent}66`;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillText(vibeLabel, padX + 20, y + 31);

  y += format === "story" ? 96 : 74;

  // 4. Hero Academic Card (CGPA / SGPA + Overall Attendance)
  const heroH = format === "story" ? 360 : 280;
  drawRoundedRect(ctx, padX, y, contentW, heroH, 24);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = hairline;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Left half: CGPA / SGPA
  const halfW = contentW / 2;
  ctx.fillStyle = muted;
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.fillText("ACADEMIC STANDING", padX + 42, y + 58);

  const primaryGpa =
    data.cgpa !== null && data.cgpa > 0
      ? data.cgpa.toFixed(2)
      : data.sgpa !== null && data.sgpa > 0
      ? data.sgpa.toFixed(2)
      : "—";
  ctx.fillStyle = chalk;
  ctx.font = `700 ${format === "story" ? 132 : 108}px "JetBrains Mono", monospace`;
  ctx.fillText(primaryGpa, padX + 40, y + (format === "story" ? 210 : 178));

  ctx.fillStyle = accent;
  ctx.font = '600 24px "JetBrains Mono", monospace';
  const gpaCaption =
    data.cgpa !== null && data.cgpa > 0
      ? data.sgpa
        ? `CGPA · LATEST SGPA ${data.sgpa.toFixed(2)}`
        : "OVERALL CGPA"
      : "SEMESTER SGPA";
  ctx.fillText(gpaCaption, padX + 42, y + heroH - 46);

  // Vertical divider
  ctx.strokeStyle = hairline;
  ctx.beginPath();
  ctx.moveTo(padX + halfW, y + 36);
  ctx.lineTo(padX + halfW, y + heroH - 36);
  ctx.stroke();

  // Right half: Attendance Health
  ctx.fillStyle = muted;
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.fillText("ATTENDANCE HEALTH", padX + halfW + 42, y + 58);

  ctx.fillStyle = data.overallAttendancePct >= 85 ? accent : brass;
  ctx.font = `700 ${format === "story" ? 132 : 108}px "JetBrains Mono", monospace`;
  ctx.fillText(`${data.overallAttendancePct}%`, padX + halfW + 40, y + (format === "story" ? 210 : 178));

  ctx.fillStyle = muted;
  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.fillText(
    `${data.safeSubjects}/${data.totalSubjects} SUBJECTS SAFE (≥85%)`,
    padX + halfW + 42,
    y + heroH - 46
  );

  y += heroH + (format === "story" ? 36 : 26);

  // 5. Two-column Bento Stats (Hours Attended + Condonation Saved)
  const statH = format === "story" ? 240 : 190;
  const gap = 28;
  const colW = (contentW - gap) / 2;

  // Card A: Total Hours Attended
  drawRoundedRect(ctx, padX, y, colW, statH, 22);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = hairline;
  ctx.stroke();

  ctx.fillStyle = muted;
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText("CLASSES ATTENDED", padX + 36, y + 52);

  ctx.fillStyle = chalk;
  ctx.font = `700 ${format === "story" ? 76 : 62}px "JetBrains Mono", monospace`;
  ctx.fillText(`${data.totalAttendedHours}`, padX + 36, y + (format === "story" ? 148 : 124));

  ctx.fillStyle = faint;
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillText(`OF ${data.totalConductedHours} CONDUCTED`, padX + 36, y + statH - 34);

  // Card B: Condonation Fee (Flat ₹500/sem)
  const cardBX = padX + colW + gap;
  drawRoundedRect(ctx, cardBX, y, colW, statH, 22);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = hairline;
  ctx.stroke();

  const condStatus = data.condonationStatus || (data.condonationSavedInr > 0 ? "saved" : "none");
  const condTitle =
    condStatus === "saved"
      ? "CONDONATION SAVED"
      : condStatus === "at_risk"
      ? "FLAT CONDONATION"
      : condStatus === "detention"
      ? "ATTENDANCE ALERT"
      : "CONDONATION FEE";
  const condValue =
    condStatus === "saved" || condStatus === "at_risk"
      ? "₹500"
      : condStatus === "detention"
      ? "RISK"
      : "—";
  const condSub =
    condStatus === "saved"
      ? "FLAT SEM FEE AVOIDED"
      : condStatus === "at_risk"
      ? "FLAT SEM FEE (75–84%)"
      : condStatus === "detention"
      ? "RECOVER TO ≥75% FIRST"
      : "FLAT ₹500 / SEMESTER";

  ctx.fillStyle = muted;
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText(condTitle, cardBX + 36, y + 52);

  ctx.fillStyle = condStatus === "saved" ? accent : brass;
  ctx.font = `700 ${format === "story" ? 76 : 62}px "JetBrains Mono", monospace`;
  ctx.fillText(condValue, cardBX + 36, y + (format === "story" ? 148 : 124));

  ctx.fillStyle = faint;
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillText(condSub, cardBX + 36, y + statH - 34);

  y += statH + (format === "story" ? 36 : 26);

  // 6. Top Scoring Subject Card
  const topH = format === "story" ? 260 : 196;
  drawRoundedRect(ctx, padX, y, contentW, topH, 22);
  ctx.fillStyle = cardBg2;
  ctx.fill();
  ctx.strokeStyle = `${accent}44`;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText("TOP SCORING SUBJECT", padX + 38, y + 54);

  ctx.fillStyle = chalk;
  ctx.font = `700 ${format === "story" ? 42 : 34}px "Space Grotesk", sans-serif`;
  const subjHeadline = `${data.topSubjectCode}${data.topSubjectName ? ` — ${data.topSubjectName}` : ""}`;
  ctx.fillText(subjHeadline.slice(0, 38), padX + 38, y + (format === "story" ? 130 : 110));

  ctx.fillStyle = muted;
  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.fillText(data.topSubjectMeta || "CONSISTENT PERFORMANCE", padX + 38, y + topH - 42);

  // 7. Footer: easyklerp.vercel.app · Made by Sunny (Sunny in #C8A8FF lavender)
  const footerY = height - (format === "story" ? 96 : 64);
  ctx.strokeStyle = hairline;
  ctx.beginPath();
  ctx.moveTo(padX, footerY - 46);
  ctx.lineTo(width - padX, footerY - 46);
  ctx.stroke();

  ctx.font = '600 24px "JetBrains Mono", monospace';
  const leftFooter = "easyklerp.vercel.app  ·  Made by ";
  const sunnyWord = "Sunny";
  const totalFooterW = ctx.measureText(leftFooter + sunnyWord).width;
  const startFooterX = (width - totalFooterW) / 2;

  ctx.fillStyle = muted;
  ctx.fillText(leftFooter, startFooterX, footerY);
  ctx.fillStyle = "#C8A8FF";
  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.fillText(sunnyWord, startFooterX + ctx.measureText(leftFooter).width, footerY);
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}
