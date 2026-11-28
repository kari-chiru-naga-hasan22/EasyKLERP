import React, { useMemo, useState } from "react";
import { ArrowUpDown, Search } from "lucide-react";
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
  const [tab, setTab] = useState<FeeTab>("catalog");
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [sortAsc, setSortAsc] = useState<boolean>(true);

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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F3F1EC]">
          Fee Payments & Global Price Catalog
        </h1>
        <p className="mt-1 text-xs text-[#9B968E]">
          Read-only access to My Payments, Semester Fee Structure, and every item extracted across
          all ERP &ldquo;Payment For&rdquo; dropdowns.
        </p>
      </div>

      {/* Sub-Tabs */}
      <div className="inline-flex flex-wrap rounded-xl border border-[#262523] bg-[#141413] p-1 gap-1">
        {(
          [
            { id: "catalog", label: `All Fee Prices (${catalog?.catalog.length || 0})` },
            { id: "payments", label: `My Payments (${fees?.payments.length || 0})` },
            { id: "structure", label: "My SEM Fee Structure" },
          ] as { id: FeeTab; label: string }[]
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
              tab === t.id
                ? "bg-[#D97736] text-[#0C0C0B] font-semibold"
                : "text-[#9B968E] hover:text-[#F3F1EC]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: GLOBAL PRICE CATALOG */}
      {tab === "catalog" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B968E]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Condonation, Revaluation, Coursera, Migration, Duplicate..."
                className="w-full rounded-lg border border-[#262523] bg-[#141413] pl-10 pr-4 py-2.5 text-xs text-[#F3F1EC] placeholder-[#6E6A63] focus:border-[#D97736] focus:outline-none"
              />
            </div>
            <button
              onClick={() => setSortAsc((s) => !s)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#262523] bg-[#141413] px-4 py-2.5 text-xs font-medium text-[#F3F1EC] hover:border-[#D97736]/60"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-[#D97736]" />
              Price: {sortAsc ? "Low → High" : "High → Low"}
            </button>
          </div>

          {/* Category Filter Chips */}
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setSelectedCategory("ALL")}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                selectedCategory === "ALL"
                  ? "border-[#D97736] bg-[#D97736]/15 text-[#F3F1EC]"
                  : "border-[#262523] bg-[#141413] text-[#9B968E] hover:text-[#F3F1EC]"
              }`}
            >
              All Categories
            </button>
            {(catalog?.categories || []).map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                  selectedCategory === cat
                    ? "border-[#D97736] bg-[#D97736]/15 text-[#F3F1EC]"
                    : "border-[#262523] bg-[#141413] text-[#9B968E] hover:text-[#F3F1EC]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-[#262523] bg-[#141413] overflow-hidden">
            {loadingCatalog && filteredCatalog.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#9B968E]">
                Scanning ERP payment sections concurrently...
              </div>
            ) : filteredCatalog.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#9B968E]">
                No fee items match &ldquo;{search}&rdquo;.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#262523] bg-[#0C0C0B] text-[#9B968E]">
                      <th className="px-4 py-3 font-medium">Payment Item</th>
                      <th className="px-4 py-3 font-medium">ERP Section</th>
                      <th className="px-4 py-3 font-medium text-right">Fee Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262523]">
                    {filteredCatalog.map((item, idx) => (
                      <tr key={`${item.category}-${item.item}-${idx}`} className="hover:bg-[#1C1B1A]">
                        <td className="px-4 py-3 font-medium text-[#F3F1EC]">{item.item}</td>
                        <td className="px-4 py-3 text-[#9B968E]">{item.category}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-[#D97736] tabular-nums">
                          {item.price !== null
                            ? `₹${item.price.toLocaleString("en-IN")}`
                            : "Variable"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MY PAYMENTS */}
      {tab === "payments" && (
        <div className="rounded-xl border border-[#262523] bg-[#141413] overflow-hidden">
          {loading && !fees ? (
            <div className="p-8 text-center text-xs text-[#9B968E]">Loading payment receipts...</div>
          ) : (fees?.payments.length || 0) === 0 ? (
            <div className="p-8 text-center text-xs text-[#9B968E]">No payment history found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#262523] bg-[#0C0C0B] text-[#9B968E]">
                    {Object.keys(fees!.payments[0])
                      .filter((k) => !k.endsWith("_href"))
                      .map((col) => (
                        <th key={col} className="px-4 py-3 font-medium">
                          {col}
                        </th>
                      ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#262523] font-mono tabular-nums">
                  {fees!.payments.map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#1C1B1A]">
                      {Object.keys(fees!.payments[0])
                        .filter((k) => !k.endsWith("_href"))
                        .map((col) => (
                          <td key={col} className="px-4 py-3 text-[#F3F1EC]">
                            {col.toLowerCase().includes("amount") ? `₹${row[col]}` : row[col]}
                          </td>
                        ))}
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
              className="rounded-xl border border-[#262523] bg-[#141413] overflow-hidden"
            >
              <div className="border-b border-[#262523] bg-[#0C0C0B] px-4 py-3 font-display text-sm font-semibold text-[#F3F1EC]">
                {tbl.title}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#262523] text-[#9B968E]">
                      {tbl.headers.map((h) => (
                        <th key={h} className="px-4 py-2.5 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262523] font-mono tabular-nums">
                    {tbl.rows.map((r, rIdx) => (
                      <tr key={rIdx} className="hover:bg-[#1C1B1A]">
                        {tbl.headers.map((h) => (
                          <td key={h} className="px-4 py-2.5 text-[#F3F1EC]">
                            {r[h]}
                          </td>
                        ))}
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
