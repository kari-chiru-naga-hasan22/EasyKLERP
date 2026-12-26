import React, { useEffect, useState } from "react";
import { usePrivacy } from "@/context/PrivacyContext";
import { getSavedAvatar, subscribeAvatar } from "@/lib/anilistAvatars";
import { useCharacter, type Character } from "@/lib/characters";
import { readableName } from "@/lib/text";
import type { ProfileSummary } from "@/lib/types";

interface StudentPictureProps {
  profile: Pick<ProfileSummary, "name" | "photo_url">;
  /** Shown in place of the ERP photo, which is then not loaded at all. */
  character: Character | null;
}

/** Fills its frame with the character, else the ERP photo, else the initials. */
export const StudentPicture: React.FC<StudentPictureProps> = ({ profile, character }) => {
  const { privacyBlur } = usePrivacy();
  const [noPhoto, setNoPhoto] = useState(false);
  useEffect(() => setNoPhoto(false), [profile.photo_url]);

  if (character) return <img src={character.src} alt="" className="h-full w-full object-cover" />;

  const blur = privacyBlur ? "privacy-blur" : "";
  if (profile.photo_url && !noPhoto) {
    return <img src={profile.photo_url} alt="" onError={() => setNoPhoto(true)} className={`h-full w-full object-cover ${blur}`} />;
  }
  const initials = readableName(profile.name).split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <span className={`flex h-full items-center justify-center text-2xl font-medium text-ink-secondary ${blur}`}>{initials}</span>
  );
};

/** The picture the student chose for themself. A chosen one that does not load gives way to the next. */
export const MyPicture: React.FC<Pick<StudentPictureProps, "profile">> = ({ profile }) => {
  const character = useCharacter();
  const [avatar, setAvatar] = useState(getSavedAvatar);
  const [failed, setFailed] = useState(0);
  useEffect(() => {
    setAvatar(getSavedAvatar()); // The account can change between the first render and here
    return subscribeAvatar(setAvatar);
  }, []);
  useEffect(() => setFailed(0), [avatar?.imageUrl, avatar?.fallbackImageUrl]);

  const src = [avatar?.imageUrl, avatar?.fallbackImageUrl].filter(Boolean)[failed];
  if (!src) return <StudentPicture profile={profile} character={character} />;
  return (
    <img
      src={src}
      alt={avatar?.name || ""}
      referrerPolicy="no-referrer"
      onError={() => setFailed((n) => n + 1)}
      className="h-full w-full object-cover object-top"
    />
  );
};
