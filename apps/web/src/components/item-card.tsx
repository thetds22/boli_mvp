"use client";

import type { SessionItemDto } from "@boli/shared";
import { formatPaiseToInr } from "@/lib/currency";

interface ItemCardProps {
  item: SessionItemDto;
  isActive: boolean;
  sessionEnded: boolean;
  toggling: boolean;
  onToggleActive: (itemId: string | null) => void;
}

export function ItemCard({
  item,
  isActive,
  sessionEnded,
  toggling,
  onToggleActive,
}: ItemCardProps) {
  const soldOut = item.stockAvailable <= 0;

  return (
    <div
      className={`rounded-2xl border p-4 transition ${
        isActive
          ? "border-emerald-500 bg-emerald-950/25 shadow-lg shadow-emerald-950/30"
          : "border-zinc-800 bg-zinc-900"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-zinc-800 px-2 py-0.5 font-mono text-xs font-bold text-zinc-100">
              #{item.code}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                soldOut
                  ? "bg-red-500/20 text-red-300"
                  : "bg-zinc-800 text-zinc-300"
              }`}
            >
              {soldOut
                ? "Sold Out"
                : `${item.stockAvailable}/${item.stockTotal} left`}
            </span>
          </div>
          <h3 className="mt-2 truncate text-base font-semibold text-white">
            {item.title}
          </h3>
          <p className="mt-0.5 text-lg font-bold text-emerald-400">
            {formatPaiseToInr(item.pricePaise)}
          </p>
        </div>

        <button
          type="button"
          disabled={sessionEnded || toggling}
          onClick={() => onToggleActive(isActive ? null : item.id)}
          className={`shrink-0 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition disabled:opacity-40 ${
            isActive
              ? "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
              : "bg-zinc-800 text-zinc-100 hover:bg-zinc-700"
          }`}
        >
          {isActive ? "Active On-Screen" : "Set Active"}
        </button>
      </div>
    </div>
  );
}