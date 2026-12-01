import React, { useEffect, useMemo, useState } from "react";
import { Check, Copy, Plus, Trash2, Users, X } from "lucide-react";
import {
  decodeFreeSlotCode,
  encodeFreeSlotCode,
  FREE_SLOT_DAYS,
  getDemoSampleFriends,
  intersectFreeSlots,
  loadSavedFriends,
  saveFriends,
  type SavedFriendCode,
} from "@/lib/freeSlots";
import { KL_PERIOD_TIMES } from "@/lib/periodTimings";
import { copyToClipboard } from "@/lib/whatsappCopy";
import type { TimetableSlot } from "@/lib/types";

interface FreeSlotMatcherModalProps {
  isOpen: boolean;
  onClose: () => void;
  weekly: Record<string, TimetableSlot[]> | undefined | null;
  isDemo?: boolean;
}

export const FreeSlotMatcherModal: React.FC<FreeSlotMatcherModalProps> = ({
  isOpen,
  onClose,
  weekly,
  isDemo = false,
}) => {
  const myCode = useMemo(() => encodeFreeSlotCode(weekly), [weekly]);
  const myMatrix = useMemo(() => decodeFreeSlotCode(myCode), [myCode]);

  const [friends, setFriends] = useState<SavedFriendCode[]>(() => loadSavedFriends());
  const [newLabel, setNewLabel] = useState("");
  const [newCode, setNewCode] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    saveFriends(friends);
  }, [friends]);

  const enabledFriends = useMemo(
    () =>
      friends
        .filter((f) => f.enabled)
        .map((f) => ({ friend: f, matrix: decodeFreeSlotCode(f.code) }))
        .filter((x): x is { friend: SavedFriendCode; matrix: boolean[][] } => Boolean(x.matrix)),
    [friends]
  );

  const overlap = useMemo(() => {
    if (!myMatrix) return { commonMatrix: [], windows: [] };
    const matrices = [myMatrix, ...enabledFriends.map((x) => x.matrix)];
    return intersectFreeSlots(matrices, 10);
  }, [myMatrix, enabledFriends]);

  if (!isOpen) return null;

  const handleCopyMyCode = async (withInvite: boolean) => {
    const text = withInvite
      ? `Hey! Paste my EasyKLERP Free-Slot Code to find our common breaks (zero personal data):\n*${myCode}*`
      : myCode;
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleAddFriend = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedCode = newCode.trim();
    const decoded = decodeFreeSlotCode(trimmedCode);
    if (!decoded) {
      setErrorMsg("Invalid code. Must start with EK1- and be 17 characters.");
      return;
    }
    if (friends.length >= 5) {
      setErrorMsg("You can save up to 5 friends at a time.");
      return;
    }
    const label = newLabel.trim() || `Friend ${friends.length + 1}`;
    setFriends((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        code: trimmedCode,
        enabled: true,
      },
    ]);
    setNewLabel("");
    setNewCode("");
  };

  const handleLoadDemoFriends = () => {
    setErrorMsg(null);
    setFriends(getDemoSampleFriends());
  };

  const toggleFriend = (id: string) => {
    setFriends((prev) =>
      prev.map((f) => (f.id === id ? { ...f, enabled: !f.enabled } : f))
    );
  };

  const removeFriend = (id: string) => {
    setFriends((prev) => prev.filter((f) => f.id !== id));
  };

  const topGaps = overlap.windows.slice(0, 4);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl rounded-2xl border border-hairline-strong bg-surface-1 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-hairline bg-surface-2">
          <div className="flex items-center gap-2.5">
            <Users className="h-4 w-4 text-emerald" />
            <h3 className="font-display text-base font-bold text-ink-primary">
              Find Free Slots with Friends
            </h3>
            <span className="rounded-full border border-hairline bg-surface-1 px-2 py-0.5 font-mono text-[10px] text-ink-muted">
              Zero-PII Bitmask
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-muted hover:text-ink-primary hover:bg-surface-1"
            aria-label="Close Free Slot Matcher"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* My Code Bar */}
          <div className="rounded-xl border border-emerald/30 bg-emerald/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-emerald font-semibold">
                Your Free-Slot Code (No Name / Roll No. / Courses)
              </div>
              <div className="mt-1 font-mono text-base font-bold text-ink-primary tracking-wide select-all">
                {myCode}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => handleCopyMyCode(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald px-3 py-1.5 font-mono text-xs font-bold text-canvas hover:opacity-90 active:scale-95 transition-all"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedCode ? "Copied!" : "Copy My Free-Slot Code"}</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopyMyCode(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface-1 px-3 py-1.5 font-mono text-xs text-ink-primary hover:bg-surface-2 active:scale-95 transition-all"
              >
                <span>Copy WhatsApp Invite</span>
              </button>
            </div>
          </div>

          {/* Add Friend Form + Saved Friends */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <form
              onSubmit={handleAddFriend}
              className="md:col-span-5 rounded-xl border border-hairline bg-surface-2/60 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  Add Friend Code (Max 5)
                </span>
                {(isDemo || friends.length === 0) && (
                  <button
                    type="button"
                    onClick={handleLoadDemoFriends}
                    className="font-mono text-[10px] text-emerald hover:underline"
                  >
                    Load Sample Friends
                  </button>
                )}
              </div>
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder='Label (e.g. "Hasan")'
                className="w-full rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-emerald focus:outline-none"
              />
              <input
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="Paste EK1-... code"
                className="w-full rounded-lg border border-hairline bg-surface-1 px-3 py-1.5 font-mono text-xs text-ink-primary placeholder:text-ink-muted focus:border-emerald focus:outline-none"
              />
              {errorMsg && (
                <div className="text-[11px] font-mono text-status-danger">{errorMsg}</div>
              )}
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald/40 bg-emerald/15 px-3 py-2 font-mono text-xs font-semibold text-emerald hover:bg-emerald/25 active:scale-95 transition-all"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Friend</span>
              </button>
            </form>

            <div className="md:col-span-7 rounded-xl border border-hairline bg-surface-2/60 p-4 space-y-2.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Comparing Against ({enabledFriends.length} selected)
              </div>
              {friends.length === 0 ? (
                <div className="py-6 text-center text-xs text-ink-muted">
                  No friends added yet. Paste a friend&apos;s <span className="font-mono">EK1-</span> code or click{" "}
                  <button
                    type="button"
                    onClick={handleLoadDemoFriends}
                    className="text-emerald underline"
                  >
                    Load Sample Friends
                  </button>
                  .
                </div>
              ) : (
                <div className="space-y-2">
                  {friends.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-surface-1 px-3 py-2"
                    >
                      <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={f.enabled}
                          onChange={() => toggleFriend(f.id)}
                          className="h-4 w-4 accent-emerald rounded"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-ink-primary truncate">
                            {f.label}
                          </div>
                          <div className="font-mono text-[10px] text-ink-muted truncate">
                            {f.code}
                          </div>
                        </div>
                      </label>
                      <button
                        type="button"
                        onClick={() => removeFriend(f.id)}
                        className="p-1 text-ink-muted hover:text-status-danger"
                        aria-label={`Remove ${f.label}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Best Common Gaps Highlight */}
          <div className="rounded-xl border border-brass/35 bg-brass/10 px-4 py-3">
            <div className="font-mono text-[10px] uppercase tracking-wider text-brass font-semibold">
              Best Common Gaps ({1 + enabledFriends.length} {enabledFriends.length === 0 ? "person" : "people"})
            </div>
            <div className="mt-1 font-mono text-xs text-ink-primary tabular-nums">
              {topGaps.length === 0
                ? "No common free periods found across selected schedules."
                : topGaps
                    .map(
                      (g) =>
                        `${g.day} ${g.startTime}–${g.endTime} (${g.periodsCount} ${
                          g.periodsCount === 1 ? "period" : "periods"
                        })`
                    )
                    .join("  ·  ")}
            </div>
          </div>

          {/* Mon-Sat Overlap Grid (P1..P10) */}
          <div className="rounded-xl border border-hairline bg-surface-1 overflow-x-auto">
            <table className="w-full text-left text-[11px] font-mono">
              <thead>
                <tr className="border-b border-hairline bg-surface-2 text-ink-muted">
                  <th className="px-3 py-2">Day</th>
                  {Array.from({ length: 10 }, (_, idx) => {
                    const p = idx + 1;
                    return (
                      <th key={p} className="px-2 py-2 text-center whitespace-nowrap">
                        <div>P{p}</div>
                        <div className="text-[9px] font-normal text-ink-muted">
                          {KL_PERIOD_TIMES[p]?.start}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {FREE_SLOT_DAYS.map((day, dIdx) => (
                  <tr key={day}>
                    <td className="px-3 py-2 font-bold text-ink-primary">{day}</td>
                    {Array.from({ length: 10 }, (_, pIdx) => {
                      const isFree = Boolean(overlap.commonMatrix[dIdx]?.[pIdx]);
                      return (
                        <td key={pIdx} className="px-1.5 py-1.5 text-center">
                          <span
                            className={`inline-block w-full rounded px-1.5 py-1 text-[10px] font-semibold ${
                              isFree
                                ? "bg-emerald/20 text-emerald border border-emerald/40"
                                : "bg-surface-2 text-ink-muted/60"
                            }`}
                          >
                            {isFree ? "FREE" : "·"}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
