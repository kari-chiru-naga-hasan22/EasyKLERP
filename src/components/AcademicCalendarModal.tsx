import React, { useState } from "react";
import {
  Calendar as CalendarIcon,
  Check,
  Plus,
  RotateCcw,
  Trash2,
  X,
  AlertTriangle,
  Info,
  Layers,
} from "lucide-react";
import {
  getDefaultCalendarConfig,
  getAcademicCalendarConfig,
  TRACK_OPTIONS,
  type AcademicCalendarConfig,
  type ExamEventExclusion,
  type HolidayItem,
} from "@/lib/academicCalendar";

interface AcademicCalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AcademicCalendarConfig;
  onSave: (newConfig: AcademicCalendarConfig) => void;
  onReset?: () => void;
}

export const AcademicCalendarModal: React.FC<AcademicCalendarModalProps> = ({
  isOpen,
  onClose,
  config,
  onSave,
  onReset,
}) => {
  const [localConfig, setLocalConfig] = useState<AcademicCalendarConfig>(config);
  const [newHolidayName, setNewHolidayName] = useState("");
  const [newHolidayDate, setNewHolidayDate] = useState("");

  if (!isOpen) return null;

  const handleTrackChange = (newTrackId: string) => {
    const updated = getAcademicCalendarConfig(localConfig.termKey, newTrackId);
    setLocalConfig(updated);
    onSave(updated);
  };

  const handleStartDateChange = (val: string) => {
    if (!val) return; // Cleared or half-typed date
    const updated = { ...localConfig, classworkStart: val };
    setLocalConfig(updated);
    onSave(updated);
  };

  const handleLastDayChange = (val: string) => {
    if (!val) return;
    const updated = { ...localConfig, lastInstructionDay: val };
    setLocalConfig(updated);
    onSave(updated);
  };

  const toggleExclusion = (id: string) => {
    const updatedExclusions = localConfig.exclusions.map((ex) =>
      ex.id === id ? { ...ex, enabled: !ex.enabled } : ex
    );
    const updated = { ...localConfig, exclusions: updatedExclusions };
    setLocalConfig(updated);
    onSave(updated);
  };

  const changeExclusionAppliesTo = (id: string, appliesTo: "all" | "p_only") => {
    const updatedExclusions = localConfig.exclusions.map((ex) =>
      ex.id === id ? { ...ex, appliesTo } : ex
    );
    const updated = { ...localConfig, exclusions: updatedExclusions };
    setLocalConfig(updated);
    onSave(updated);
  };

  const toggleHoliday = (id: string) => {
    const updatedHolidays = localConfig.holidays.map((h) =>
      h.id === id ? { ...h, enabled: !h.enabled } : h
    );
    const updated = { ...localConfig, holidays: updatedHolidays };
    setLocalConfig(updated);
    onSave(updated);
  };

  const addCustomHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHolidayName.trim() || !newHolidayDate) return;
    const newItem: HolidayItem = {
      id: `custom_${Date.now()}`,
      name: newHolidayName.trim(),
      date: newHolidayDate,
      enabled: true,
      isCustom: true,
    };
    const updated = {
      ...localConfig,
      holidays: [...localConfig.holidays, newItem].sort((a, b) => a.date.localeCompare(b.date)),
    };
    setLocalConfig(updated);
    onSave(updated);
    setNewHolidayName("");
    setNewHolidayDate("");
  };

  const removeHoliday = (id: string) => {
    const updated = {
      ...localConfig,
      holidays: localConfig.holidays.filter((h) => h.id !== id),
    };
    setLocalConfig(updated);
    onSave(updated);
  };

  const handleReset = () => {
    if (onReset) {
      onReset();
    } else {
      const def = getDefaultCalendarConfig(config.termKey, config.trackId);
      setLocalConfig(def);
      onSave(def);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl border border-hairline bg-surface-1 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-hairline px-6 py-4 bg-surface-2/60">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-emerald/15 p-2 text-emerald">
              <CalendarIcon className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-ink-primary">
                Academic Calendar &amp; Instructional Days
              </h3>
              <p className="text-xs text-ink-secondary font-mono">
                {localConfig.shortLabel || "Y23/Y24 Regular"} · {localConfig.semesterLabel || "Even Sem"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:text-ink-primary hover:bg-surface-2 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
          {/* Track Selector Bar */}
          <div className="space-y-2 rounded-xl border border-hairline bg-canvas p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-ink-primary uppercase tracking-wider text-[11px] font-mono flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-emerald" />
                Academic Program Track
              </span>
              <span className="font-mono text-[10px] text-ink-muted">
                Auto-detected from Admission Date
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
              {TRACK_OPTIONS.map((track) => {
                const isSelected = localConfig.trackId === track.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => handleTrackChange(track.id)}
                    className={`rounded-lg p-2 text-left font-mono transition-all border ${
                      isSelected
                        ? "border-emerald bg-emerald/10 text-ink-primary font-bold shadow-sm"
                        : "border-hairline bg-surface-1 text-ink-muted hover:text-ink-primary hover:border-hairline-strong"
                    }`}
                  >
                    <div className="text-[11px] leading-tight">{track.shortLabel}</div>
                    <div className="text-[9px] text-ink-muted truncate mt-0.5">{track.label}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Key Dates Banner */}
          <div className="rounded-xl border border-hairline bg-canvas p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-ink-primary uppercase tracking-wider text-[11px] font-mono">
                Instructional Term Window
              </span>
              {localConfig.detentionDate && (
                <span className="rounded bg-brass/15 px-2 py-0.5 text-[10px] font-mono font-semibold text-brass">
                  Detention: {localConfig.detentionDate}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-mono text-ink-secondary mb-1">
                  Classwork Commencement
                </label>
                <input
                  type="date"
                  value={localConfig.classworkStart}
                  onChange={(e) => handleStartDateChange(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 font-mono text-ink-primary focus:border-emerald focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono text-ink-secondary mb-1">
                  Last Instruction Day (Class Stop)
                </label>
                <input
                  type="date"
                  value={localConfig.lastInstructionDay}
                  onChange={(e) => handleLastDayChange(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 font-mono text-ink-primary focus:border-emerald focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-start gap-2 text-[11px] text-ink-muted leading-relaxed">
              <Info className="h-4 w-4 text-brass shrink-0 mt-0.5" />
              <span>
                Classes stop counting strictly on <strong>{localConfig.lastInstructionDay}</strong>.
                {localConfig.detentionDate && (
                  <> Detention published on <strong>{localConfig.detentionDate}</strong>.</>
                )}
                {localConfig.endExamsStart && (
                  <> Semester/Term End exams begin on <strong>{localConfig.endExamsStart}</strong>.</>
                )}
              </span>
            </div>
          </div>

          {/* Exam & Event Exclusions */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-xs font-bold uppercase tracking-wider text-ink-primary">
                Exams &amp; Special Event Weeks
              </h4>
              <span className="text-[11px] text-ink-muted">Checked items deduct from remaining classes</span>
            </div>

            <div className="space-y-2">
              {localConfig.exclusions.map((ex) => (
                <div
                  key={ex.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-hairline bg-canvas p-3"
                >
                  <label className="flex items-center gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={ex.enabled}
                      onChange={() => toggleExclusion(ex.id)}
                      className="h-4 w-4 rounded border-hairline bg-surface-2 text-emerald focus:ring-emerald accent-emerald cursor-pointer"
                    />
                    <div>
                      <div className="font-medium text-ink-primary flex items-center gap-2">
                        <span>{ex.name}</span>
                        {ex.alongWithClasswork && (
                          <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 text-[9px] font-mono text-sky-400">
                            Along with classwork
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-ink-muted">
                        {ex.startDate} → {ex.endDate}
                        {ex.alongWithClasswork && (
                          <span className="text-[10px] text-ink-muted ml-2">
                            (Classes run concurrently unless toggled)
                          </span>
                        )}
                      </div>
                    </div>
                  </label>

                  {ex.id === "lab_insem" && ex.enabled && (
                    <div className="flex items-center gap-1.5 self-end sm:self-center">
                      <span className="text-[10px] text-ink-muted">Exclude:</span>
                      <button
                        type="button"
                        onClick={() => changeExclusionAppliesTo(ex.id, "p_only")}
                        className={`rounded px-2 py-0.5 text-[10px] font-mono transition-colors ${
                          ex.appliesTo === "p_only"
                            ? "bg-emerald text-canvas font-semibold"
                            : "bg-surface-2 text-ink-secondary hover:text-ink-primary"
                        }`}
                      >
                        Labs Only
                      </button>
                      <button
                        type="button"
                        onClick={() => changeExclusionAppliesTo(ex.id, "all")}
                        className={`rounded px-2 py-0.5 text-[10px] font-mono transition-colors ${
                          ex.appliesTo === "all"
                            ? "bg-emerald text-canvas font-semibold"
                            : "bg-surface-2 text-ink-secondary hover:text-ink-primary"
                        }`}
                      >
                        All Classes
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Holidays List & Custom Add Form */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-xs font-bold uppercase tracking-wider text-ink-primary">
                Declared Holidays ({localConfig.holidays.filter((h) => h.enabled).length} Active)
              </h4>
              <span className="text-[11px] text-ink-muted">Uncheck to treat as working day</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
              {localConfig.holidays.map((h) => (
                <div
                  key={h.id}
                  className={`flex items-center justify-between rounded-lg border p-2.5 transition-colors ${
                    h.enabled
                      ? "border-hairline bg-canvas text-ink-primary"
                      : "border-hairline/60 bg-surface-2/40 text-ink-muted opacity-60"
                  }`}
                >
                  <label className="flex items-center gap-2.5 min-w-0 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={h.enabled}
                      onChange={() => toggleHoliday(h.id)}
                      className="h-3.5 w-3.5 rounded border-hairline bg-surface-2 text-emerald focus:ring-emerald accent-emerald cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="truncate font-medium text-xs">{h.name}</div>
                      <div className="font-mono text-[10px] text-ink-muted">{h.date}</div>
                    </div>
                  </label>

                  {h.isCustom && (
                    <button
                      onClick={() => removeHoliday(h.id)}
                      title="Remove custom holiday"
                      className="text-ink-muted hover:text-status-danger p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Add Custom Holiday Form */}
            <form
              onSubmit={addCustomHoliday}
              className="flex flex-col sm:flex-row items-center gap-2 pt-2 border-t border-hairline"
            >
              <input
                type="date"
                value={newHolidayDate}
                onChange={(e) => setNewHolidayDate(e.target.value)}
                className="w-full sm:w-auto rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 font-mono text-xs text-ink-primary focus:border-emerald focus:outline-none"
                placeholder="Holiday Date"
                required
              />
              <input
                type="text"
                value={newHolidayName}
                onChange={(e) => setNewHolidayName(e.target.value)}
                placeholder="Holiday description (e.g. Extra Pongal Break)"
                className="w-full sm:flex-1 rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 text-xs text-ink-primary focus:border-emerald focus:outline-none"
                required
              />
              <button
                type="submit"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1 rounded-lg bg-emerald px-3.5 py-1.5 font-mono text-xs font-semibold text-canvas hover:bg-emerald/90 transition-colors shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-hairline px-6 py-3.5 bg-surface-2/40">
          <button
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-ink-muted hover:text-brass transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset to Track Defaults</span>
          </button>
          <button
            onClick={onClose}
            className="rounded-lg bg-emerald px-4 py-1.5 font-medium text-xs text-canvas hover:bg-emerald/90 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
