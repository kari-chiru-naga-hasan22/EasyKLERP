import React, { useEffect, useState } from "react";
import { StudentPicture } from "@/components/StudentPicture";
import { usePrivacy } from "@/context/PrivacyContext";
import { useCharacter } from "@/lib/characters";
import { getSavedAvatar, subscribeAvatar, type AniListCharacter } from "@/lib/anilistAvatars";
import type { ProfileSummary } from "@/lib/types";
import { readableName } from "@/lib/text";

interface IdCardProps {
  profile: Pick<ProfileSummary, "name" | "university_id" | "program" | "photo_url">;
  /** Short facts at the bottom, for example the CGPA. */
  facts?: { label: string; value: React.ReactNode }[];
  className?: string;
}

/** The student's own card, hanging from a strap. */
export const IdCard: React.FC<IdCardProps> = ({ profile, facts = [], className = "" }) => {
  const { privacyBlur } = usePrivacy();
  const character = useCharacter();
  const [avatarStep, setAvatarStep] = useState<0 | 1 | 2>(0);
  const [customAvatar, setCustomAvatar] = useState<AniListCharacter | null>(() => getSavedAvatar());
  const blur = privacyBlur ? "privacy-blur" : "";
  const name = readableName(profile.name);

  useEffect(() => subscribeAvatar(setCustomAvatar), []);
  useEffect(() => setAvatarStep(0), [customAvatar?.imageUrl, customAvatar?.fallbackImageUrl]);

  const activeAvatarSrc =
    customAvatar && avatarStep === 0
      ? customAvatar.imageUrl
      : customAvatar && avatarStep === 1 && customAvatar.fallbackImageUrl
        ? customAvatar.fallbackImageUrl
        : "";

  return (
    <div className={`id-card w-[208px] ${className}`}>
      <div aria-hidden className="mx-auto -mt-6 h-20 w-4 bg-[repeating-linear-gradient(0deg,#5A5D66_0_7px,#3B3D44_7px_10px)]" />
      <div aria-hidden className="relative z-10 mx-auto -mb-2 h-4 w-9 rounded-md bg-[#C5C9D2]" />
      <div className="sheet overflow-hidden rounded-2xl bg-surface-1 shadow-[0_24px_48px_-16px_rgb(0_0_0/0.55)]">
        <div className="flex h-14 items-end bg-accent px-4 pb-2.5 text-sm font-semibold text-accent-fg">EasyKLERP</div>
        <div className="p-4">
          <div className="h-[76px] w-[64px] overflow-hidden rounded-lg bg-surface-2">
            {activeAvatarSrc ? (
              <img
                src={activeAvatarSrc}
                alt={customAvatar?.name || ""}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() =>
                  setAvatarStep((s) => (s === 0 && customAvatar?.fallbackImageUrl ? 1 : 2))
                }
                className="h-full w-full object-cover object-top"
              />
            ) : (
              <StudentPicture profile={profile} character={character} />
            )}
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
