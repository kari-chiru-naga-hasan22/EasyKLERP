import React from "react";

/** Grey rows in the shape of a list while a page loads. */
export const PageSkeleton: React.FC<{ route?: string }> = () => (
  <div className="space-y-6" role="status" aria-label="Loading">
    <div className="h-9 w-48 animate-pulse rounded-lg bg-surface-2" />
    <div className="divide-y divide-hairline rounded-xl border border-hairline bg-surface-1">
      {[64, 48, 72, 56, 60, 44].map((width) => (
        <div key={width} className="flex animate-pulse items-center gap-4 px-4 py-4 md:px-5">
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="h-4 rounded bg-surface-2" style={{ width: `${width}%` }} />
            <div className="h-2.5 rounded-full bg-surface-2" />
          </div>
          <div className="h-7 w-12 rounded bg-surface-2" />
        </div>
      ))}
    </div>
  </div>
);
