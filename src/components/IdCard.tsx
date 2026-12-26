import React from "react";
import { MyPicture } from "@/components/StudentPicture";
import { usePrivacy } from "@/context/PrivacyContext";
import type { ProfileSummary } from "@/lib/types";
import { readableName } from "@/lib/text";

interface IdCardProps {
  profile: Pick<ProfileSummary, "name" | "university_id" | "program" | "photo_url">;
  /** Short facts at the bottom, for example the CGPA. */
  facts?: { label: string; value: React.ReactNode }[];
  className?: string;
  /** The card lying on its side, for narrow screens. It opens the profile. */
  wide?: boolean;
  onOpen?: () => void;
}

/** The student's own card, hanging from a strap. */
export const IdCard: React.FC<IdCardProps> = ({ profile, facts = [], className = "", wide = false, onOpen }) => {
  const { privacyBlur } = usePrivacy();
  const blur = privacyBlur ? "privacy-blur" : "";
  const name = readableName(profile.name);

  if (wide) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${name}, open your profile`}
        className={`sheet w-full overflow-hidden rounded-2xl bg-surface-1 text-left shadow-[0_18px_36px_-20px_rgb(0_0_0/0.5)] ${className}`}
      >
        <span className="relative flex h-9 items-center bg-accent px-4 text-sm font-semibold text-accent-fg">
          EasyKLERP
          <span aria-hidden className="absolute left-1/2 h-2.5 w-12 -translate-x-1/2 rounded-full bg-black/35" />
          <span className="ml-auto text-xs font-normal">by Sunny</span>
        </span>
        <span className="flex items-center gap-4 p-4">
          <span className="block h-[76px] w-[64px] shrink-0 overflow-hidden rounded-lg bg-surface-2">
            <MyPicture profile={profile} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-xl font-medium leading-[1.15] tracking-[-0.03em]">{name}</span>
            <span className={`mt-1 block text-sm tabular-nums text-ink-secondary ${blur}`}>{profile.university_id}</span>
          </span>
          {facts.map((f) => (
            <span key={f.label} className="shrink-0 border-l border-hairline pl-4">
              <span className="block text-xs text-ink-secondary">{f.label}</span>
              <span className={`figure block text-2xl ${blur}`}>{f.value}</span>
            </span>
          ))}
        </span>
      </button>
    );
  }

  return (
    <div className={`id-card w-[208px] ${className}`}>
      <div aria-hidden className="mx-auto -mt-6 h-20 w-4 bg-[repeating-linear-gradient(0deg,#5A5D66_0_7px,#3B3D44_7px_10px)]" />
      <div aria-hidden className="relative z-10 mx-auto -mb-2 h-4 w-9 rounded-md bg-[#C5C9D2]" />
      <div className="sheet overflow-hidden rounded-2xl bg-surface-1 shadow-[0_24px_48px_-16px_rgb(0_0_0/0.55)]">
        <div className="flex h-14 items-end bg-accent px-4 pb-2.5 text-sm font-semibold text-accent-fg">EasyKLERP</div>
        <div className="p-4">
          <div className="h-[76px] w-[64px] overflow-hidden rounded-lg bg-surface-2">
            <MyPicture profile={profile} />
          </div>
          <p className="mt-3 line-clamp-2 text-xl font-medium leading-[1.1] tracking-[-0.03em]">{name}</p>
          <p className={`mt-1 text-xs tabular-nums text-ink-secondary ${blur}`}>{profile.university_id}</p>
          {facts.length > 0 ? (
            <div className="mt-3 flex items-end justify-between gap-2 border-t border-hairline pt-3">
              <dl className="flex min-w-0 flex-wrap gap-4">
                {facts.map((f) => (
                  <div key={f.label} className="min-w-0">
                    <dt className="text-xs text-ink-secondary">{f.label}</dt>
                    <dd className={`figure text-lg ${blur}`}>{f.value}</dd>
                  </div>
                ))}
              </dl>
              <span className="shrink-0 cursor-default select-none whitespace-nowrap font-mono text-[10px] leading-none tracking-tight text-ink-muted">
                by <span className="font-semibold text-accent">Sunny</span>
              </span>
            </div>
          ) : (
            <div className="mt-3 flex justify-end border-t border-hairline pt-2.5">
              <span className="cursor-default select-none whitespace-nowrap font-mono text-[10px] leading-none tracking-tight text-ink-muted">
                by <span className="font-semibold text-accent">Sunny</span>
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
