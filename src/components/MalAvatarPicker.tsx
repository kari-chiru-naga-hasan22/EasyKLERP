import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Grid2x2, Loader2, RotateCcw, Search, X } from "lucide-react";
import {
  fetchTopCharacters,
  getSavedAvatar,
  JikanRateLimitError,
  POPULAR_MAL_CHARACTERS,
  QUICK_CHARACTER_EXAMPLES,
  saveAvatar,
  searchCharacters,
  subscribeAvatar,
  type MalCharacter,
} from "@/lib/malAvatars";
import { Button, Dialog, inputClass } from "./ui";

const DEBOUNCE_MS = 350;

export const MalAvatarPicker: React.FC = () => {
  const [selected, setSelected] = useState<MalCharacter | null>(() => getSavedAvatar());
  const [popular, setPopular] = useState<MalCharacter[]>(POPULAR_MAL_CHARACTERS);
  const [browserOpen, setBrowserOpen] = useState(false);

  // Sync live if avatar changes anywhere else
  useEffect(() => subscribeAvatar(setSelected), []);

  // Refresh Popular 7 softly from Jikan (never triggers ERP health errors)
  useEffect(() => {
    const controller = new AbortController();
    fetchTopCharacters(1, 7, controller.signal)
      .then((res) => {
        if (res.items.length >= 7) {
          setPopular(res.items.slice(0, 7));
        }
      })
      .catch(() => {
        // Keep curated fallback silently
      });
    return () => controller.abort();
  }, []);

  const handleSelect = (char: MalCharacter) => {
    saveAvatar(char);
  };

  const handleReset = () => {
    saveAvatar(null);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-ink-primary">Picture on your ID card</p>
        {selected && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-accent transition-colors"
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
            Use ERP photo
          </button>
        )}
      </div>

      {/* Popular 7 + More */}
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
        {popular.map((char) => {
          const isActive = selected?.malId === char.malId;
          return (
            <button
              key={char.malId}
              type="button"
              title={char.name}
              aria-label={`Use ${char.name}`}
              aria-pressed={isActive}
              onClick={() => handleSelect(char)}
              className={`group relative aspect-[3/4] overflow-hidden rounded-xl bg-surface-2 transition-all ${
                isActive
                  ? "ring-2 ring-accent ring-offset-2 ring-offset-surface-1"
                  : "border border-hairline-strong hover:border-accent"
              }`}
            >
              <img
                src={char.imageUrl}
                alt={char.name}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
              />
              {isActive && (
                <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-accent-fg shadow-sm">
                  <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden />
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setBrowserOpen(true)}
          aria-label="Browse more MyAnimeList characters"
          title="More characters"
          className="flex aspect-[3/4] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-hairline-strong bg-surface-2/60 text-xs font-medium text-ink-secondary transition-colors hover:border-accent hover:text-accent"
        >
          <Grid2x2 className="h-4 w-4" aria-hidden />
          <span className="text-[11px]">More</span>
        </button>
      </div>

      {selected && (
        <p className="text-xs text-ink-secondary truncate">
          Selected: <span className="font-medium text-ink-primary">{selected.name}</span>
        </p>
      )}

      {browserOpen && (
        <MalAvatarBrowserDialog
          selected={selected}
          onSelect={(char) => {
            handleSelect(char);
            setBrowserOpen(false);
          }}
          onReset={() => {
            handleReset();
            setBrowserOpen(false);
          }}
          onClose={() => setBrowserOpen(false)}
        />
      )}
    </div>
  );
};

interface MalAvatarBrowserDialogProps {
  selected: MalCharacter | null;
  onSelect: (char: MalCharacter) => void;
  onReset: () => void;
  onClose: () => void;
}

const MalAvatarBrowserDialog: React.FC<MalAvatarBrowserDialogProps> = ({
  selected,
  onSelect,
  onReset,
  onClose,
}) => {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<MalCharacter[]>([]);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Debounce search input
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(input.trim()), DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [input]);

  const loadPage = useCallback(
    async (targetQuery: string, targetPage: number, append: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        const res = targetQuery
          ? await searchCharacters(targetQuery, targetPage, 24, controller.signal)
          : await fetchTopCharacters(targetPage, 24, controller.signal);

        if (controller.signal.aborted) return;
        setItems((prev) => {
          if (!append) return res.items;
          const seen = new Set(prev.map((c) => c.malId));
          const merged = [...prev];
          for (const nextItem of res.items) {
            if (!seen.has(nextItem.malId)) {
              seen.add(nextItem.malId);
              merged.push(nextItem);
            }
          }
          return merged;
        });
        setPage(res.page);
        setHasNextPage(res.hasNextPage);
        setError(null);
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === "AbortError") return;
        if (err instanceof JikanRateLimitError) {
          setError(err.message);
        } else {
          setError(err?.message || "Could not load characters from MyAnimeList.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    []
  );

  // Initial load & search change
  useEffect(() => {
    void loadPage(query, 1, false);
    return () => abortRef.current?.abort();
  }, [query, loadPage]);

  // Infinite scroll observer
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasNextPage || loading || loadingMore || error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadPage(query, page + 1, true);
        }
      },
      { rootMargin: "240px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, loading, loadingMore, error, query, page, loadPage]);

  return (
    <Dialog
      title="Choose an ID card picture"
      note="Powered by MyAnimeList (Jikan API)"
      size="lg"
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button look="quiet" onClick={onReset}>
            <RotateCcw className="h-4 w-4" aria-hidden />
            Reset to ERP photo
          </Button>
          <Button look="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Search bar */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden
          />
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search any anime character (e.g. Gojo, Levi, Naruto)…"
            autoFocus
            className={`${inputClass} pl-9 pr-9`}
          />
          {input && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setInput("");
                setQuery("");
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-muted hover:text-ink-primary"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Quick example chips */}
        <div className="flex flex-wrap gap-1.5">
          {QUICK_CHARACTER_EXAMPLES.map((example) => {
            const active = query.toLowerCase() === example.toLowerCase();
            return (
              <button
                key={example}
                type="button"
                onClick={() => {
                  setInput(example);
                  setQuery(example);
                }}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-hairline-strong bg-surface-2 text-ink-secondary hover:border-accent hover:text-accent"
                }`}
              >
                {example}
              </button>
            );
          })}
        </div>

        {/* Error banner */}
        {error && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-warn/40 bg-status-warn/10 px-4 py-3 text-xs text-ink-primary">
            <span>{error}</span>
            <Button
              look="secondary"
              className="!min-h-[32px] !px-3 !text-xs"
              onClick={() => void loadPage(query, items.length > 0 ? page + 1 : 1, items.length > 0)}
            >
              Retry
            </Button>
          </div>
        )}

        {/* Loading skeleton */}
        {loading ? (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[3/4] animate-pulse rounded-xl bg-surface-2"
              />
            ))}
          </div>
        ) : items.length === 0 && !error ? (
          <p className="py-12 text-center text-sm text-ink-secondary">
            No characters found for &ldquo;{query}&rdquo;.
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
            {items.map((char) => {
              const isActive = selected?.malId === char.malId;
              return (
                <button
                  key={char.malId}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onSelect(char)}
                  className={`group flex flex-col overflow-hidden rounded-xl border bg-surface-1 text-left transition-all ${
                    isActive
                      ? "border-accent ring-2 ring-accent"
                      : "border-hairline-strong hover:border-accent"
                  }`}
                >
                  <div className="relative aspect-[3/4] w-full overflow-hidden bg-surface-2">
                    <img
                      src={char.imageUrl}
                      alt={char.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                    />
                    {isActive && (
                      <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-accent-fg shadow-sm">
                        <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
                      </span>
                    )}
                  </div>
                  <div className="px-2 py-1.5">
                    <p className="truncate text-xs font-medium text-ink-primary">
                      {char.name}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Infinite scroll sentinel & Load more fallback */}
        <div ref={sentinelRef} className="flex justify-center py-2">
          {loadingMore ? (
            <div className="inline-flex items-center gap-2 text-xs text-ink-secondary">
              <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden />
              Loading more characters…
            </div>
          ) : hasNextPage && !loading && !error ? (
            <Button
              look="quiet"
              className="!text-xs"
              onClick={() => void loadPage(query, page + 1, true)}
            >
              Load more
            </Button>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
};
