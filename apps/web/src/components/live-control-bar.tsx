"use client";

import type { LiveSessionSummaryDto } from "@boli/shared";
import { useState, type FormEvent } from "react";

interface LiveControlBarProps {
  businessName: string;
  sessions: LiveSessionSummaryDto[];
  selectedSession: LiveSessionSummaryDto | null;
  onSelectSession: (sessionId: string) => void;
  onStartLive: (title: string) => Promise<void>;
  onEndLive: (sessionId: string) => Promise<void>;
  onSignOut: () => void;
}

export function LiveControlBar({
  businessName,
  sessions,
  selectedSession,
  onSelectSession,
  onStartLive,
  onEndLive,
  onSignOut,
}: LiveControlBarProps) {
  const [showStartForm, setShowStartForm] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleStart(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      await onStartLive(title.trim());
      setTitle("");
      setShowStartForm(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleEnd() {
    if (!selectedSession || selectedSession.status !== "LIVE") return;
    setBusy(true);
    try {
      await onEndLive(selectedSession.id);
    } finally {
      setBusy(false);
    }
  }

  const isLive = selectedSession?.status === "LIVE";

  return (
    <header className="sticky top-0 z-20 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight">Boli</span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  isLive
                    ? "bg-red-500/20 text-red-400"
                    : "bg-zinc-800 text-zinc-400"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    isLive ? "animate-pulse bg-red-500" : "bg-zinc-500"
                  }`}
                />
                {isLive ? "LIVE" : "OFFLINE"}
              </span>
            </div>
            <p className="truncate text-xs text-zinc-400">{businessName}</p>
          </div>

          <div className="flex items-center gap-2">
            {isLive ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleEnd}
                className="rounded-xl bg-red-500/20 px-3 py-2 text-xs font-semibold text-red-300 ring-1 ring-red-500/40 hover:bg-red-500/30 disabled:opacity-50"
              >
                End Live
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowStartForm((v) => !v)}
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                + Start Live
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-xl border border-zinc-800 px-2.5 py-2 text-xs text-zinc-400 hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>

        {sessions.length > 0 && (
          <div className="flex items-center gap-2">
            <select
              aria-label="Select Live Session"
              value={selectedSession?.id ?? ""}
              onChange={(e) => onSelectSession(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.status === "LIVE" ? "🔴 " : "⏹ "}
                  {s.title}
                </option>
              ))}
            </select>
            {isLive && (
              <button
                type="button"
                onClick={() => setShowStartForm((v) => !v)}
                className="shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 hover:border-zinc-700"
              >
                New
              </button>
            )}
          </div>
        )}

        {showStartForm && (
          <form onSubmit={handleStart} className="flex gap-2">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Friday Thrift Drop — Bandra"
              className="flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              Go Live
            </button>
          </form>
        )}
      </div>
    </header>
  );
}