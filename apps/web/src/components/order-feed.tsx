"use client";

import type { OrderStatus, SessionOrderDto } from "@boli/shared";
import { useEffect, useState } from "react";
import { formatPaiseToInr } from "@/lib/currency";

interface OrderFeedProps {
  orders: SessionOrderDto[];
  lastUpdatedAt: Date | null;
  onRefresh: () => void;
}

const STATUS_BADGE_STYLES: Record<OrderStatus, string> = {
  LOCKED: "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40",
  PAID: "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40",
  EXPIRED: "bg-zinc-800 text-zinc-400 ring-1 ring-zinc-700",
  SHIPPED: "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40",
  CANCELLED: "bg-red-500/20 text-red-300 ring-1 ring-red-500/40",
};

function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const remainingSec = Math.max(
    0,
    Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000),
  );
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function OrderFeed({
  orders,
  lastUpdatedAt,
  onRefresh,
}: OrderFeedProps) {
  const hasLockedOrders = orders.some((o) => o.status === "LOCKED");
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!hasLockedOrders) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasLockedOrders]);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-zinc-200">
            Live Order Feed ({orders.length})
          </h2>
          {lastUpdatedAt && (
            <p className="text-xs text-zinc-500">
              Auto-polling every 4s · Updated{" "}
              {lastUpdatedAt.toLocaleTimeString("en-IN")}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700"
        >
          Refresh
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-500">
          No orders yet. Buyer comments like &ldquo;BOOK 101&rdquo; or
          &ldquo;MINE&rdquo; will appear here in real time.
        </div>
      ) : (
        <div className="space-y-2.5">
          {orders.map((order) => (
            <div
              key={order.id}
              className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-zinc-200">
                    {order.referenceId}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_BADGE_STYLES[order.status]}`}
                  >
                    {order.status}
                  </span>
                </div>
                <span className="text-sm font-bold text-white">
                  {formatPaiseToInr(order.amountPaise)}
                </span>
              </div>

              <div className="mt-2 flex items-center justify-between text-xs text-zinc-400">
                <span className="truncate">
                  #{order.itemCode} · {order.itemTitle} ·{" "}
                  {order.buyerName ? `@${order.buyerName}` : order.buyerIgScopedId}
                </span>

                {order.status === "LOCKED" && (
                  <span className="shrink-0 font-mono font-semibold text-amber-300">
                    {formatCountdown(order.expiresAt, nowMs)}
                  </span>
                )}
                {order.status === "SHIPPED" && order.awbCode && (
                  <span className="shrink-0 font-mono text-sky-300">
                    AWB: {order.awbCode}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}