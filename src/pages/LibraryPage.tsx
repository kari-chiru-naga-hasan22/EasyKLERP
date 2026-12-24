import React, { useState } from "react";
import { BookMarked, CheckCircle2, Clock, AlertTriangle, ShieldCheck } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import type { LibraryResponse } from "@/lib/types";

interface LibraryPageProps {
  library: LibraryResponse | null;
  loading: boolean;
}

type LibraryTab = "issued" | "nodue" | "history";

export const LibraryPage: React.FC<LibraryPageProps> = ({ library, loading }) => {
  const [tab, setTab] = useState<LibraryTab>("issued");

  if (loading && !library) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs font-mono text-ink-secondary">
        Loading Library books &amp; No-Due clearance...
      </div>
    );
  }

  if (!library) {
    return (
      <div className="rounded-xl border border-hairline bg-surface-1 p-8 text-xs text-ink-muted">
        Library &amp; No-Due data unavailable.
      </div>
    );
  }

  const { summary, issued_books, history, nodue } = library;
  const dueSoonOrOverdueCount = issued_books.filter(
    (b) => b.status === "Due Soon" || b.status === "Overdue"
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-hairline">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
            Circulation &amp; Clearance
          </div>
          <h1 className="mt-1 font-display text-2xl lg:text-3xl font-bold tracking-tight text-ink-primary">
            Library Dues &amp; No-Due Check
          </h1>
        </div>
        <span className="font-mono text-xs text-ink-secondary">
          Central Library &amp; Department Clearances
        </span>
      </div>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-hairline bg-surface-1 p-4">
          <div className="font-mono text-[11px] uppercase tracking-wider text-ink-secondary">
            Issued Books
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-ink-primary">
            {summary.issued_count}
          </div>
        </div>

        <div className="rounded-xl border border-brass/35 bg-surface-1 p-4">
          <div className="font-mono text-[11px] uppercase tracking-wider text-brass">
            Due Soon / Overdue
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-brass">
            {dueSoonOrOverdueCount}
          </div>
        </div>

        <div
          className={`rounded-xl border bg-surface-1 p-4 ${
            summary.total_fine_inr > 0 ? "border-status-danger/40" : "border-hairline"
          }`}
        >
          <div className="font-mono text-[11px] uppercase tracking-wider text-ink-secondary">
            Pending Fine (₹)
          </div>
          <div
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              summary.total_fine_inr > 0 ? "text-status-danger" : "text-status-safe"
            }`}
          >
            ₹{summary.total_fine_inr}
          </div>
        </div>

        <div
          className={`rounded-xl border bg-surface-1 p-4 ${
            summary.nodue_cleared ? "border-status-safe/35" : "border-status-warn/35"
          }`}
        >
          <div className="font-mono text-[11px] uppercase tracking-wider text-ink-secondary">
            No-Due Status
          </div>
          <div
            className={`mt-1 font-mono text-xl font-bold ${
              summary.nodue_cleared ? "text-status-safe" : "text-status-warn"
            }`}
          >
            {summary.nodue_cleared === null ? "Unknown" : summary.nodue_cleared ? "Cleared" : "Pending"}
          </div>
        </div>
      </div>

      {/* Clean Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab("issued")}
          className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
            tab === "issued"
              ? "border-emerald bg-emerald text-canvas font-semibold"
              : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
          }`}
        >
          Issued Books ({issued_books.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("nodue")}
          className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
            tab === "nodue"
              ? "border-emerald bg-emerald text-canvas font-semibold"
              : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
          }`}
        >
          No-Due Clearance ({nodue.length})
        </button>
        {history.length > 0 && (
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
              tab === "history"
                ? "border-emerald bg-emerald text-canvas font-semibold"
                : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
            }`}
          >
            Borrow History ({history.length})
          </button>
        )}
      </div>

      {/* Tab Content */}
      {tab === "issued" && (
        <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
          {issued_books.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <BookMarked className="mx-auto h-8 w-8 text-emerald" />
              <div className="text-sm font-medium text-ink-primary">No books currently issued</div>
              <div className="text-xs text-ink-muted">
                You have zero active library issues or overdue books.
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-hairline bg-surface-2/60 font-mono text-[10px] uppercase text-ink-muted">
                    <th className="py-3 px-4 font-medium">Book Title &amp; Author</th>
                    <th className="py-3 px-4 font-medium">Accession No</th>
                    <th className="py-3 px-4 font-medium">Issue Date</th>
                    <th className="py-3 px-4 font-medium">Due Date</th>
                    <th className="py-3 px-4 font-medium text-right">Fine</th>
                    <th className="py-3 px-4 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {issued_books.map((book, idx) => (
                    <tr key={`${book.accession_no}-${idx}`} className="hover:bg-surface-2/40">
                      <td className="py-3 px-4">
                        <div className="font-medium text-ink-primary">{book.title}</div>
                        <div className="text-[11px] text-ink-secondary mt-0.5">{book.author}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-brass tabular-nums">
                        {book.accession_no}
                      </td>
                      <td className="py-3 px-4 font-mono text-ink-secondary tabular-nums">
                        {book.issue_date}
                      </td>
                      <td className="py-3 px-4 font-mono text-ink-primary tabular-nums">
                        {book.due_date}
                      </td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums">
                        <span className={book.fine_inr > 0 ? "text-status-danger font-bold" : "text-ink-muted"}>
                          ₹{book.fine_inr}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <StatusBadge
                          status={
                            book.status === "Overdue"
                              ? "danger"
                              : book.status === "Due Soon"
                                ? "warn"
                                : "safe"
                          }
                          label={book.status}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === "nodue" && (
        <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
          {nodue.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <ShieldCheck className="mx-auto h-8 w-8 text-emerald" />
              <div className="text-sm font-medium text-ink-primary">No pending No-Due records</div>
              <div className="text-xs text-ink-muted">
                No clearance holds or pending departmental dues found on KLERP.
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-hairline bg-surface-2/60 font-mono text-[10px] uppercase text-ink-muted">
                    <th className="py-3 px-4 font-medium">Department / Unit</th>
                    <th className="py-3 px-4 font-medium">Remarks</th>
                    <th className="py-3 px-4 font-medium text-right">Dues</th>
                    <th className="py-3 px-4 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {nodue.map((row, idx) => (
                    <tr key={`${row.department}-${idx}`} className="hover:bg-surface-2/40">
                      <td className="py-3 px-4 font-medium text-ink-primary">{row.department}</td>
                      <td className="py-3 px-4 text-ink-secondary">{row.remarks}</td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums">
                        <span className={row.dues_inr > 0 ? "text-status-danger font-bold" : "text-ink-muted"}>
                          ₹{row.dues_inr}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                            row.status === "Cleared"
                              ? "bg-status-safe/15 text-status-safe"
                              : "bg-status-warn/15 text-status-warn"
                          }`}
                        >
                          {row.status === "Cleared" ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === "history" && history.length > 0 && (
        <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-hairline bg-surface-2/60 font-mono text-[10px] uppercase text-ink-muted">
                  <th className="py-3 px-4 font-medium">Book Title</th>
                  <th className="py-3 px-4 font-medium">Accession No</th>
                  <th className="py-3 px-4 font-medium">Issued</th>
                  <th className="py-3 px-4 font-medium">Returned</th>
                  <th className="py-3 px-4 font-medium text-right">Fine</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline font-mono tabular-nums">
                {history.map((book, idx) => (
                  <tr key={`${book.accession_no}-${idx}`} className="hover:bg-surface-2/40">
                    <td className="py-3 px-4 font-sans font-medium text-ink-primary">{book.title}</td>
                    <td className="py-3 px-4 text-brass">{book.accession_no}</td>
                    <td className="py-3 px-4 text-ink-secondary">{book.issue_date}</td>
                    <td className="py-3 px-4 text-ink-secondary">{book.due_date}</td>
                    <td className="py-3 px-4 text-right text-ink-muted">₹{book.fine_inr}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
