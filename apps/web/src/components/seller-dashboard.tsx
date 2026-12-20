"use client";

import type {
  LiveSessionDetailDto,
  LiveSessionSummaryDto,
} from "@boli/shared";
import { useCallback, useEffect, useState } from "react";
import {
  addSessionItem,
  ApiError,
  createSession,
  endLiveSession,
  getSessionDetail,
  listSessions,
  setActiveSessionItem,
} from "@/lib/api";
import { AuthGate } from "./auth-gate";
import { ItemCard } from "./item-card";
import { LiveControlBar } from "./live-control-bar";
import { OrderFeed } from "./order-feed";
import { QuickAddItemForm } from "./quick-add-item-form";

const TOKEN_STORAGE_KEY = "boli_seller_token";

export function SellerDashboard() {
  const [token, setToken] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState("Boli Studio");
  const [sessions, setSessions] = useState<LiveSessionSummaryDto[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [detail, setDetail] = useState<LiveSessionDetailDto | null>(null);
  const [activeTab, setActiveTab] = useState<"catalog" | "orders">("catalog");
  const [togglingItem, setTogglingItem] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  useEffect(() => {
    const saved = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (saved) {
      setToken(saved);
    }
  }, []);

  const handleAuthenticated = useCallback((newToken: string) => {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setError(null);
  }, []);

  const handleSignOut = useCallback(() => {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setSessions([]);
    setSelectedSessionId(null);
    setDetail(null);
  }, []);

  const refreshSessions = useCallback(async () => {
    if (!token) return;
    try {
      const res = await listSessions(token);
      setBusinessName(res.seller.businessName);
      setSessions(res.sessions);
      setSelectedSessionId((current) => {
        if (current && res.sessions.some((s) => s.id === current)) {
          return current;
        }
        const liveFirst = res.sessions.find((s) => s.status === "LIVE");
        return liveFirst?.id ?? res.sessions[0]?.id ?? null;
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleSignOut();
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load sessions");
    }
  }, [token, handleSignOut]);

  const refreshDetail = useCallback(async () => {
    if (!token || !selectedSessionId) {
      setDetail(null);
      return;
    }
    try {
      const res = await getSessionDetail(token, selectedSessionId);
      setDetail(res);
      setLastUpdatedAt(new Date());
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleSignOut();
        return;
      }
      setError(
        err instanceof Error ? err.message : "Failed to load session details",
      );
    }
  }, [token, selectedSessionId, handleSignOut]);

  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  useEffect(() => {
    void refreshDetail();
    if (!token || !selectedSessionId) return;

    const interval = setInterval(() => {
      void refreshDetail();
    }, 4000);
    return () => clearInterval(interval);
  }, [token, selectedSessionId, refreshDetail]);

  if (!token) {
    return <AuthGate onAuthenticated={handleAuthenticated} />;
  }

  const selectedSession =
    detail?.session ??
    sessions.find((s) => s.id === selectedSessionId) ??
    null;

  async function handleStartLive(title: string) {
    if (!token) return;
    const created = await createSession(token, { title });
    setSessions((prev) => [created, ...prev]);
    setSelectedSessionId(created.id);
  }

  async function handleEndLive(sessionId: string) {
    if (!token) return;
    const ended = await endLiveSession(token, sessionId);
    setSessions((prev) => prev.map((s) => (s.id === ended.id ? ended : s)));
    await refreshDetail();
  }

  async function handleAddItem(input: {
    code: string;
    title: string;
    pricePaise: number;
    stockTotal: number;
  }) {
    if (!token || !selectedSessionId) return;
    await addSessionItem(token, selectedSessionId, input);
    await refreshDetail();
  }

  async function handleToggleActive(itemId: string | null) {
    if (!token || !selectedSessionId) return;
    setTogglingItem(true);
    try {
      const updated = await setActiveSessionItem(
        token,
        selectedSessionId,
        itemId,
      );
      setSessions((prev) =>
        prev.map((s) => (s.id === updated.id ? updated : s)),
      );
      setDetail((prev) => (prev ? { ...prev, session: updated } : prev));
    } finally {
      setTogglingItem(false);
    }
  }

  return (
    <div className="min-h-screen pb-20">
      <LiveControlBar
        businessName={businessName}
        sessions={sessions}
        selectedSession={selectedSession}
        onSelectSession={setSelectedSessionId}
        onStartLive={handleStartLive}
        onEndLive={handleEndLive}
        onSignOut={handleSignOut}
      />

      <main className="mx-auto max-w-5xl px-4 py-4">
        {error && (
          <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        {!selectedSession ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center">
            <h2 className="text-lg font-semibold text-white">
              No Live Sessions Yet
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Tap &ldquo;+ Start Live&rdquo; above to launch your first
              Comment-to-Checkout session.
            </p>
          </div>
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-2 md:hidden">
              <button
                type="button"
                onClick={() => setActiveTab("catalog")}
                className={`rounded-xl py-2.5 text-sm font-semibold ${
                  activeTab === "catalog"
                    ? "bg-zinc-100 text-zinc-950"
                    : "bg-zinc-900 text-zinc-400"
                }`}
              >
                Catalog ({detail?.items.length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("orders")}
                className={`rounded-xl py-2.5 text-sm font-semibold ${
                  activeTab === "orders"
                    ? "bg-zinc-100 text-zinc-950"
                    : "bg-zinc-900 text-zinc-400"
                }`}
              >
                Orders ({detail?.orders.length ?? 0})
              </button>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div
                className={`space-y-4 ${
                  activeTab === "orders" ? "hidden md:block" : ""
                }`}
              >
                <QuickAddItemForm
                  disabled={selectedSession.status !== "LIVE"}
                  onAddItem={handleAddItem}
                />

                <div className="space-y-3">
                  <h2 className="text-sm font-semibold text-zinc-200">
                    Session Items ({detail?.items.length ?? 0})
                  </h2>
                  {detail && detail.items.length > 0 ? (
                    detail.items.map((item) => (
                      <ItemCard
                        key={item.id}
                        item={item}
                        isActive={selectedSession.activeItemId === item.id}
                        sessionEnded={selectedSession.status !== "LIVE"}
                        toggling={togglingItem}
                        onToggleActive={handleToggleActive}
                      />
                    ))
                  ) : (
                    <div className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
                      Add your first item above (e.g. #101) and tap &ldquo;Set
                      Active&rdquo; when you hold it up on camera.
                    </div>
                  )}
                </div>
              </div>

              <div
                className={activeTab === "catalog" ? "hidden md:block" : ""}
              >
                <OrderFeed
                  orders={detail?.orders ?? []}
                  lastUpdatedAt={lastUpdatedAt}
                  onRefresh={() => void refreshDetail()}
                />
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}