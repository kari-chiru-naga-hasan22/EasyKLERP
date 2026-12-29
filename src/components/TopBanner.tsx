import React, { useEffect, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { markBannerSeen, selectActiveAnnouncement, type Announcement } from "@/lib/announcements";
import type { NavRoute } from "@/lib/types";

interface TopBannerProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
}

export const TopBanner: React.FC<TopBannerProps> = ({ activeRoute, onNavigate }) => {
  // Pick once per logged-in session and mark seen immediately so it shows strictly once
  const [banner, setBanner] = useState<Announcement | null>(() => selectActiveAnnouncement());

  useEffect(() => {
    if (banner) {
      markBannerSeen(banner.id);
    }
  }, [banner]);

  // Hide immediately if the user navigates to the banner's target tab
  useEffect(() => {
    if (banner?.targetTab && activeRoute === banner.targetTab) {
      setBanner(null);
    }
  }, [activeRoute, banner]);

  if (!banner) return null;

  const isFeature = banner.type === "feature";

  return (
    <div
      role="status"
      className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-accent/30 bg-accent/10 px-3.5 py-2.5 text-sm text-ink-primary sm:flex-nowrap"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 sm:flex-nowrap">
        <span
          className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-wide ${
            isFeature
              ? "bg-accent text-accent-fg"
              : "border border-hairline-strong bg-surface-2 text-ink-secondary"
          }`}
        >
          {banner.badge}
        </span>
        <p className="min-w-0 text-[13px] leading-snug text-ink-primary sm:text-sm">
          {banner.text}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
        {banner.ctaLabel && banner.targetTab && (
          <button
            type="button"
            onClick={() => {
              const target = banner.targetTab!;
              setBanner(null);
              onNavigate(target);
            }}
            className="inline-flex min-h-[30px] items-center gap-1 whitespace-nowrap rounded-full bg-accent px-3 text-xs font-medium text-accent-fg transition-colors hover:bg-accent/90"
          >
            {banner.ctaLabel}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
        <button
          type="button"
          aria-label="Dismiss announcement"
          onClick={() => setBanner(null)}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-surface-2 hover:text-ink-primary"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
};
