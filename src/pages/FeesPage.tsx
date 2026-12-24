import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ArrowUpDown, Check, Copy, Search } from "lucide-react";
import { usePrivacy } from "@/context/PrivacyContext";
import { Notice } from "@/components/ui";
import { parseAmountInr } from "@/lib/fees";
import type { FeeCatalogResponse, FeesResponse } from "@/lib/types";

interface FeesPageProps {
  fees: FeesResponse | null;
  catalog: FeeCatalogResponse | null;
  loading: boolean;
  loadingCatalog: boolean;
}

type FeeTab = "catalog" | "payments" | "structure";

export const FeesPage: React.FC<FeesPageProps> = ({
  fees,
  catalog,
  loading,
  loadingCatalog,
}) => {
  const { privacyBlur } = usePrivacy();
  const [tab, setTab] = useState<FeeTab>("payments");
  const dues = Object.entries(fees?.dues || {}).filter(([, amount]) => parseAmountInr(amount) > 0);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    (catalog?.catalog || []).forEach((i) => {
      counts[i.category] = (counts[i.category] || 0) + 1;
    });
    return counts;
  }, [catalog]);

  const filteredCatalog = useMemo(() => {
    const items = catalog?.catalog || [];
    const q = search.trim().toLowerCase();
    return items
      .filter((item) => {
        if (selectedCategory !== "ALL" && item.category !== selectedCategory) return false;
        if (!q) return true;
        return (
          item.item.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          String(item.price ?? "").includes(q)
        );
      })
      .sort((a, b) => {
        const pa = a.price ?? 0;
        const pb = b.price ?? 0;
        return sortAsc ? pa - pb : pb - pa;
      });
  }, [catalog, search, selectedCategory, sortAsc]);

  const handleCopy = (idx: number, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1400);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-semibold text-ink-primary md:text-3xl">Fees</h1>
        </div>

        {/* Animated Sub-Tabs */}
        <div className="inline-flex flex-wrap rounded-xl border border-hairline bg-surface-1 p-1 gap-1">
          {(
            [
              { id: "payments", label: `My payments (${fees?.payments.length || 0})` },
              { id: "structure", label: "Semester fees" },
              { id: "catalog", label: `Price list (${catalog?.catalog.length || 0})` },
            ] as { id: FeeTab; label: string }[]
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`relative rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  active ? "text-canvas font-semibold" : "text-ink-secondary hover:text-ink-primary"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="fee-tab-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-accent"
                  />
                )}
                <span className="relative z-10">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {dues.length > 0 && (
        <Notice title="Listed on the dues page of the ERP">
          {dues.map(([name, amount]) => `${name}: ₹${parseAmountInr(amount).toLocaleString("en-IN")}`).join(", ")}. Check it on the ERP before you pay.
        </Notice>
      )}

      {/* TAB 1: GLOBAL PRICE CATALOG */}
      {tab === "catalog" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-accent" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Condonation, Revaluation, Coursera, Migration, Duplicate..."
                className="w-full rounded-lg border border-hairline-strong bg-surface-1 pl-10 pr-4 py-2.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent focus:outline-none"
              />
            </div>
            <button
              onClick={() => setSortAsc((s) => !s)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-hairline-strong bg-surface-1 px-4 py-2.5 text-xs font-medium text-ink-primary hover:border-status-warn/60 transition-colors"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-status-warn" />
              <span className="tabular-nums">Price: {sortAsc ? "low to high" : "high to low"}</span>
            </button>
          </div>

          {/* Category Filter Pills with Counts */}
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setSelectedCategory("ALL")}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                selectedCategory === "ALL"
                  ? "border-accent bg-accent/15 text-ink-primary"
                  : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
              }`}
            >
              <span>All Categories</span>
              <span className="tabular-nums text-xs text-ink-muted">
                {catalog?.catalog.length || 0}
              </span>
            </button>
            {(catalog?.categories || []).map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  selectedCategory === cat
                    ? "border-accent bg-accent/15 text-ink-primary"
                    : "border-hairline bg-surface-1 text-ink-secondary hover:text-ink-primary"
                }`}
              >
                <span>{cat}</span>
                <span className="tabular-nums text-xs text-ink-muted">
                  {categoryCounts[cat] || 0}
                </span>
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
            {loadingCatalog && filteredCatalog.length === 0 ? (
              <div className="p-8 text-center text-xs tabular-nums text-ink-secondary">
                Scanning ERP payment sections concurrently...
              </div>
            ) : filteredCatalog.length === 0 ? (
              <div className="p-8 text-center text-xs text-ink-muted">
                No fee items match &ldquo;{search}&rdquo;.
              </div>
            ) : (
              <div className="max-h-[60vh] overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-surface-2 border-b border-hairline">
                    <tr className="text-ink-muted tabular-nums text-xs">
                      <th className="px-4 py-3 font-medium">Payment Item</th>
                      <th className="px-4 py-3 font-medium">ERP Section</th>
                      <th className="px-4 py-3 font-medium text-right">Fee Amount</th>
                      <th className="px-3 py-3 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {filteredCatalog.map((item, idx) => {
                      const priceStr =
                        item.price !== null
                          ? `₹${item.price.toLocaleString("en-IN")}`
                          : "Variable";
                      return (
                        <tr
                          key={`${item.category}-${item.item}-${idx}`}
                          className="hover:bg-surface-2/60 transition-colors"
                        >
                          <td className="px-4 py-3 font-medium text-ink-primary">{item.item}</td>
                          <td className="px-4 py-3 text-ink-secondary">{item.category}</td>
                          <td className="px-4 py-3 text-right tabular-nums font-semibold text-status-warn">
                            {priceStr}
                          </td>
                          <td className="px-3 py-3 text-right">
                            <button
                              onClick={() => handleCopy(idx, `${item.item}, ${priceStr}`)}
                              title="Copy item and fee"
                              className="rounded border border-hairline bg-canvas p-1 text-ink-muted hover:text-ink-primary"
                            >
                              {copiedIdx === idx ? (
                                <Check className="h-3 w-3 text-status-safe" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MY PAYMENTS */}
      {tab === "payments" && (
        <div className="rounded-xl border border-hairline bg-surface-1 overflow-hidden">
          {loading && !fees ? (
            <div className="p-8 text-center text-xs tabular-nums text-ink-secondary">
              Loading payment receipts...
            </div>
          ) : (fees?.payments.length || 0) === 0 ? (
            <div className="p-8 text-center text-xs text-ink-muted">No payment history found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-hairline bg-surface-2 text-ink-muted tabular-nums text-xs">
                    {Object.keys(fees!.payments[0])
                      .filter((k) => !k.endsWith("_href"))
                      .map((col) => (
                        <th
                          key={col}
                          className={`px-4 py-3 font-medium ${
                            col.toLowerCase().includes("amount") ? "text-right" : ""
                          }`}
                        >
                          {col}
                        </th>
                      ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline tabular-nums">
                  {fees!.payments.map((row, idx) => (
                    <tr key={idx} className="hover:bg-surface-2/60">
                      {Object.keys(fees!.payments[0])
                        .filter((k) => !k.endsWith("_href"))
                        .map((col) => {
                          const isAmt = col.toLowerCase().includes("amount");
                          return (
                            <td
                              key={col}
                              className={`px-4 py-3 ${
                                isAmt
                                  ? `text-right font-semibold text-status-warn ${privacyBlur ? "privacy-blur" : ""}`
                                  : "text-ink-primary"
                              }`}
                            >
                              {isAmt ? `₹${row[col]}` : row[col]}
                            </td>
                          );
                        })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SEM FEE STRUCTURE */}
      {tab === "structure" && (
        <div className="space-y-4">
          {(fees?.sem_fee_structure || []).map((tbl, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-hairline bg-surface-1 overflow-hidden"
            >
              <div className="border-b border-hairline bg-surface-2 px-4 py-3 text-sm font-semibold text-ink-primary">
                {tbl.title}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-hairline text-ink-muted tabular-nums text-xs">
                      {tbl.headers.map((h) => (
                        <th
                          key={h}
                          className={`px-4 py-2.5 font-medium ${
                            h.toLowerCase().includes("amount") || h.includes("₹")
                              ? "text-right"
                              : ""
                          }`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline tabular-nums">
                    {tbl.rows.map((r, rIdx) => (
                      <tr key={rIdx} className="hover:bg-surface-2/60">
                        {tbl.headers.map((h) => {
                          const isAmt = h.toLowerCase().includes("amount") || h.includes("₹");
                          return (
                            <td
                              key={h}
                              className={`px-4 py-2.5 ${
                                isAmt ? "text-right font-semibold text-status-warn" : "text-ink-primary"
                              }`}
                            >
                              {r[h]}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
