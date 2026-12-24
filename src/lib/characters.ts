import { useSyncExternalStore } from "react";
import arjun from "@/assets/characters/arjun.svg";
import kai from "@/assets/characters/kai.svg";
import mika from "@/assets/characters/mika.svg";
import ren from "@/assets/characters/ren.svg";
import tara from "@/assets/characters/tara.svg";
import yuki from "@/assets/characters/yuki.svg";

/** Drawn for this site. A student can show one of them instead of the ERP photo. */
export const CHARACTERS = [
  { id: "kai", name: "Kai", src: kai },
  { id: "ren", name: "Ren", src: ren },
  { id: "arjun", name: "Arjun", src: arjun },
  { id: "mika", name: "Mika", src: mika },
  { id: "yuki", name: "Yuki", src: yuki },
  { id: "tara", name: "Tara", src: tara },
] as const;

export type Character = (typeof CHARACTERS)[number];
export type CharacterId = Character["id"];

// Like the colour, it belongs to this browser and stays after signing out
const STORAGE_KEY = "easyklerp_character_v1";

const find = (id: string | null) => CHARACTERS.find((c) => c.id === id) ?? null;

function read(): Character | null {
  try {
    return find(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null; // Storage is blocked
  }
}

let current = read();
const listeners = new Set<() => void>();

function set(next: Character | null): void {
  current = next;
  listeners.forEach((tell) => tell());
}

/** The chosen character, or null for the ERP photo. */
export const getCharacter = (): Character | null => current;

export function chooseCharacter(id: CharacterId | null): void {
  try {
    if (id) localStorage.setItem(STORAGE_KEY, id);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage is blocked: the choice lasts for this visit
  }
  set(find(id));
}

/** Another open tab changed the choice. A null key means that everything was cleared. */
const onStorage = (e: StorageEvent) => {
  if (e.key === STORAGE_KEY || e.key === null) set(read());
};

function subscribe(listener: () => void): () => void {
  if (!listeners.size) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("storage", onStorage);
  };
}

export const useCharacter = (): Character | null => useSyncExternalStore(subscribe, getCharacter);
