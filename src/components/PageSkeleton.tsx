import React from "react";
import type { NavRoute } from "../lib/types";

interface PageSkeletonProps {
  route: NavRoute;
  message?: string;
}

export const PageSkeleton: React.FC<PageSkeletonProps> = ({ route, message }) => {
  const defaultMessages: Record<NavRoute, string> = {
    dashboard: "Preparing academic dashboard...",
    attendance: "Syncing live attendance register & TCBR math...",
    courses: "Fetching registered courses & syllabus handouts...",
    exams: "Syncing exam seating, results & script booklets...",
    fees: "Fetching fee ledger & transaction receipts...",
    library: "Checking Library dues & No-Due clearance...",
    profile: "Loading student academic profile dossier...",
    timetable: "Fetching weekly course timetable...",
    cgpa: "Syncing semester grades, SGPA & CGPA trends...",
    counselling: "Loading mentor counselling diary entries...",
    hallticket: "Fetching examination hallticket & exam schedule...",
  };

  const caption = message || defaultMessages[route] || "Loading data from KLERP...";

  return (
    <div className="space-y-6 animate-pulse" role="status" aria-label={caption}>
      {/* Subtle Syncing Status Caption */}
      <div className="flex items-center gap-2 text-xs font-mono text-ink-muted">
        <span className="h-2 w-2 rounded-full bg-emerald animate-ping" />
        <span>{caption}</span>
      </div>

      {route === "cgpa" ? (
        <div className="space-y-6">
          {/* Top KPI Cards Skeleton */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="rounded-xl border border-hairline bg-surface-1 p-5 space-y-3">
                <div className="h-3 w-24 bg-surface-2 rounded" />
                <div className="h-8 w-16 bg-surface-2 rounded font-mono" />
                <div className="h-2 w-32 bg-surface-2/60 rounded" />
              </div>
            ))}
          </div>

          {/* Chart Placeholder Skeleton */}
          <div className="rounded-xl border border-hairline bg-surface-1 p-6 space-y-4">
            <div className="h-4 w-40 bg-surface-2 rounded" />
            <div className="h-44 bg-surface-2/40 rounded-lg flex items-end p-4 gap-4">
              {[40, 65, 80, 95, 70, 85].map((h, idx) => (
                <div key={idx} className="flex-1 bg-surface-2 rounded-t" style={{ height: `${h}%` }} />
              ))}
            </div>
          </div>

          {/* Table Skeleton */}
          <div className="rounded-xl border border-hairline bg-surface-1 p-5 space-y-3">
            <div className="h-4 w-32 bg-surface-2 rounded" />
            <div className="space-y-2 pt-2">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="h-10 bg-surface-2/50 rounded flex items-center px-4 justify-between">
                  <div className="h-3 w-28 bg-surface-2 rounded" />
                  <div className="h-3 w-48 bg-surface-2 rounded" />
                  <div className="h-3 w-16 bg-surface-2 rounded" />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : route === "attendance" || route === "library" ? (
        <div className="space-y-6">
          {/* Aggregate Stats Card Skeleton */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="rounded-xl border border-hairline bg-surface-1 p-4 space-y-2">
                <div className="h-3 w-20 bg-surface-2 rounded" />
                <div className="h-7 w-14 bg-surface-2 rounded" />
              </div>
            ))}
          </div>

          {/* Subject Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="rounded-xl border border-hairline bg-surface-1 p-5 space-y-4">
                <div className="flex justify-between items-start">
                  <div className="space-y-1.5">
                    <div className="h-4 w-28 bg-surface-2 rounded" />
                    <div className="h-3 w-48 bg-surface-2/60 rounded" />
                  </div>
                  <div className="h-10 w-10 rounded-full bg-surface-2" />
                </div>
                <div className="h-2 w-full bg-surface-2 rounded" />
                <div className="flex justify-between">
                  <div className="h-3 w-20 bg-surface-2 rounded" />
                  <div className="h-3 w-20 bg-surface-2 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : route === "exams" ? (
        <div className="space-y-6">
          {/* Tabs bar skeleton */}
          <div className="flex gap-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-9 w-36 bg-surface-2 rounded-lg" />
            ))}
          </div>

          {/* Table Container Skeleton */}
          <div className="rounded-xl border border-hairline bg-surface-1 p-5 space-y-4">
            <div className="flex justify-between">
              <div className="h-4 w-40 bg-surface-2 rounded" />
              <div className="h-4 w-24 bg-surface-2 rounded" />
            </div>
            <div className="space-y-2 pt-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-12 bg-surface-2/40 rounded flex items-center px-4 justify-between">
                  <div className="h-3.5 w-32 bg-surface-2 rounded" />
                  <div className="h-3.5 w-60 bg-surface-2 rounded" />
                  <div className="h-3.5 w-20 bg-surface-2 rounded" />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : route === "profile" ? (
        <div className="space-y-6">
          {/* Header Card Skeleton */}
          <div className="rounded-xl border border-hairline bg-surface-1 p-6 flex items-center gap-5">
            <div className="h-20 w-20 rounded-xl bg-surface-2 shrink-0" />
            <div className="space-y-2">
              <div className="h-5 w-48 bg-surface-2 rounded" />
              <div className="h-3 w-32 bg-surface-2 rounded" />
              <div className="h-3 w-40 bg-surface-2/60 rounded" />
            </div>
          </div>

          {/* 13-Tab Pill bar Skeleton */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-8 w-24 bg-surface-2 rounded-lg shrink-0" />
            ))}
          </div>

          {/* Key-Value Details Skeleton */}
          <div className="rounded-xl border border-hairline bg-surface-1 p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="space-y-1.5 p-3 rounded-lg bg-surface-2/40 border border-hairline">
                <div className="h-2.5 w-24 bg-surface-2 rounded" />
                <div className="h-3.5 w-40 bg-surface-2 rounded" />
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Default generic clean layout skeleton */
        <div className="space-y-6">
          <div className="rounded-xl border border-hairline bg-surface-1 p-6 space-y-4">
            <div className="h-5 w-44 bg-surface-2 rounded" />
            <div className="h-3 w-72 bg-surface-2/60 rounded" />
            <div className="space-y-2 pt-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-11 bg-surface-2/40 rounded flex items-center px-4 justify-between">
                  <div className="h-3 w-32 bg-surface-2 rounded" />
                  <div className="h-3 w-48 bg-surface-2 rounded" />
                  <div className="h-3 w-20 bg-surface-2 rounded" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
