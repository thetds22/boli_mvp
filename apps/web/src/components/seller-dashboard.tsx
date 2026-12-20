"use client";

import type {
  LiveSessionDetailDto,
  LiveSessionSummaryDto,
} from "@boli/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  addSessionItem,
  ApiError,
  createSession,
  endLiveSession,
  getSessionDetail,
  listSessions,
  setActiveSessionItem,
} from "@/lib/api";
import {
  refreshSupabaseSession,
  type StoredAuthSession,
} from "@/lib/supabase-auth";
import { AuthGate } from "./auth-gate";
import { ItemCard } from "./item-card";
import { LiveControlBar } from "./live-control-bar";
import { OrderFeed } from "./order-feed";
import { QuickAddItemForm } from "./quick-add-item-form";

const AUTH_STORAGE_KEY = "boli_seller_auth";
const LEGACY_TOKEN_KEY = "boli_seller_token";
const REFRESH_BUFFER_MS = 2 * 60 * 1000;

function readStoredAuth(): StoredAuthSession | null {
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredAuthSession>;
      if (typeof parsed.accessToken === "string" && parsed.accessToken) {
        return {
          accessToken: parsed.accessToken,
          refreshToken:
            typeof parsed.refreshToken === "string"
              ? parsed.refreshToken
              : null,
          expiresAtMs:
            typeof parsed.expiresAtMs === "number" ? parsed.expiresAtMs : null,
        };
      }
    }
    const legacy = window.localStorage.getItem(LEGACY_TOKEN_KEY);
    if (legacy) {
      return { accessToken: legacy, refreshToken: null, expiresAtMs: null };
    }
  } catch {
    // ignore corrupted storage
  }
  return null;
}

export function SellerDashboard() {
  const [auth, setAuth] = useState<StoredAuthSession | null>(null);
  const authRef = useRef<StoredAuthSession | null>(null);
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
    const saved = readStoredAuth();
    if (saved) {
      authRef.current = saved;
      setAuth(saved);
    }
  }, []);

  const persistAuth = useCallback((next: StoredAuthSession) => {
    authRef.current = next;
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(next));
    window.localStorage.removeItem(LEGACY_TOKEN_KEY);
    setAuth(next);
    setError(null);
  }, []);

  const handleSignOut = useCallback(() => {
    authRef.current = null;
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_TOKEN_KEY);
    setAuth(null);
    setSessions([]);
    setSelectedSessionId(null);
    setDetail(null);
  }, []);

  const getValidToken = useCallback(
    async (forceRefresh = false): Promise<string | null> => {
      const current = authRef.current;
      if (!current) return null;

      const needsRefresh =
        forceRefresh ||
        (current.expiresAtMs !== null &&
          Date.now() + REFRESH_BUFFER_MS >= current.expiresAtMs);

      if (needsRefresh && current.refreshToken) {
        try {
          const refreshed = await refreshSupabaseSession(current.refreshToken);
          persistAuth(refreshed);
          return refreshed.accessToken;
        } catch {
          handleSignOut();
          return null;
        }
      }

      return current.accessToken;
    },
    [persistAuth, handleSignOut],
  );

  const runAuthed = useCallback(
    async <T,>(fn: (token: string) => Promise<T>): Promise<T | null> => {
      const token = await getValidToken(false);
      if (!token) return null;
      try {
        return await fn(token);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          if (authRef.current?.refreshToken) {
            const refreshedToken = await getValidToken(true);
            if (refreshedToken) {
              return await fn(refreshedToken);
            }
          }
          handleSignOut();
          return null;
        }
        throw err;
      }
    },
    [getValidToken, handleSignOut],
  );

  const refreshSessions = useCallback(async () => {
    if (!auth) return;
    try {
      const res = await runAuthed((token) => listSessions(token));
      if (!res) return;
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
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Failed to load sessions");
    }
  }, [auth, runAuthed]);

  const refreshDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!auth || !selectedSessionId) {
        setDetail(null);
        return;
      }
      try {
        const res = await runAuthed((token) =>
          getSessionDetail(token, selectedSessionId, signal),
        );
        if (!res || signal?.aborted) return;
        setDetail(res);
        setLastUpdatedAt(new Date());
        setError(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error ? err.message : "Failed to load session details",
        );
      }
    },
    [auth, selectedSessionId, runAuthed],
  );

  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  const selectedSession =
    detail?.session ??
    sessions.find((s) => s.id === selectedSessionId) ??
    null;

  useEffect(() => {
    if (!auth || !selectedSessionId) return;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let activeController: AbortController | null = null;

    const pollOnce = async () => {
      activeController?.abort();
      activeController = new AbortController();
      await refreshDetail(activeController.signal);
      if (cancelled) return;
      if (
        document.visibilityState === "visible" &&
        selectedSession?.status !== "ENDED"
      ) {
        timerId = setTimeout(() => void pollOnce(), 4000);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible" && !cancelled) {
        if (timerId) clearTimeout(timerId);
        void pollOnce();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    void pollOnce();

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      if (timerId) clearTimeout(timerId);
      activeController?.abort();
    };
  }, [auth, selectedSessionId, selectedSession?.status, refreshDetail]);

  if (!auth) {
    return <AuthGate onAuthenticated={persistAuth} />;
  }

  async function handleStartLive(title: string) {
    const created = await runAuthed((token) => createSession(token, { title }));
    if (!created) return;
    setSessions((prev) => [created, ...prev]);
    setSelectedSessionId(created.id);
  }

  async function handleEndLive(sessionId: string) {
    const ended = await runAuthed((token) => endLiveSession(token, sessionId));
    if (!ended) return;
    setSessions((prev) => prev.map((s) => (s.id === ended.id ? ended : s)));
    await refreshDetail();
  }

  async function handleAddItem(input: {
    code: string;
    title: string;
    pricePaise: number;
    stockTotal: number;
  }) {
    if (!selectedSessionId) return;
    await runAuthed((token) => addSessionItem(token, selectedSessionId, input));
    await refreshDetail();
  }

  async function handleToggleActive(itemId: string | null) {
    if (!selectedSessionId) return;
    setTogglingItem(true);
    try {
      const updated = await runAuthed((token) =>
        setActiveSessionItem(token, selectedSessionId, itemId),
      );
      if (!updated) return;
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