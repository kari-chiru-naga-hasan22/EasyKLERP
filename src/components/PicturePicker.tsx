import React from "react";
import { CHARACTERS, chooseCharacter, useCharacter } from "@/lib/characters";
import { StudentPicture } from "@/components/StudentPicture";
import type { ProfileSummary } from "@/lib/types";

/** The ERP photo, or a drawn character in its place. */
export const PicturePicker: React.FC<{ profile: Pick<ProfileSummary, "name" | "photo_url"> }> = ({ profile }) => {
  const chosen = useCharacter();
  const options = [
    { id: null, name: "My photo", picture: <StudentPicture profile={profile} character={null} /> },
    ...CHARACTERS.map((c) => ({ id: c.id, name: c.name, picture: <StudentPicture profile={profile} character={c} /> })),
  ];

  return (
    <div role="group" aria-labelledby="picture-label">
      <p id="picture-label" className="text-sm">Picture on your ID card</p>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {options.map((o) => {
          const active = (chosen?.id ?? null) === o.id;
          return (
            <button
              key={o.name}
              type="button"
              aria-pressed={active}
              onClick={() => chooseCharacter(o.id)}
              className={`rounded-xl border p-1.5 text-xs ${
                active ? "border-ink-primary font-semibold ring-1 ring-ink-primary" : "border-hairline-strong text-ink-secondary"
              }`}
            >
              <span className="mx-auto block aspect-[64/76] w-full max-w-[64px] overflow-hidden rounded-lg bg-surface-2">
                {o.picture}
              </span>
              <span className="mt-1 block truncate">{o.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
