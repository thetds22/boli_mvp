"use client";

import { useState, type FormEvent } from "react";
import {
  isSupabaseAuthConfigured,
  signInWithSupabasePassword,
  type StoredAuthSession,
} from "@/lib/supabase-auth";

interface AuthGateProps {
  onAuthenticated: (session: StoredAuthSession) => void;
}

const SHOW_DEV_AUTH =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_ENABLE_DEV_AUTH !== "false";

export function AuthGate({ onAuthenticated }: AuthGateProps) {
  const supabaseReady = isSupabaseAuthConfigured();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [devToken, setDevToken] = useState(
    SHOW_DEV_AUTH ? "boli_dev_token" : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSupabaseSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session = await signInWithSupabasePassword(email, password);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  function handleDevSubmit(e: FormEvent) {
    e.preventDefault();
    if (!devToken.trim()) {
      setError("Enter a dev token");
      return;
    }
    setError(null);
    onAuthenticated({
      accessToken: devToken.trim(),
      refreshToken: null,
      expiresAtMs: null,
    });
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-xl">
        <div className="mb-6">
          <span className="inline-block rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-400">
            Boli Seller Studio
          </span>
          <h1 className="mt-3 text-2xl font-bold tracking-tight">
            Sign in to go live
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Manage live catalog items, active-item fallback, and real-time UPI
            orders.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </div>
        )}

        {supabaseReady && (
          <form onSubmit={handleSupabaseSubmit} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seller@studio.in"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>
        )}

        {!supabaseReady && !SHOW_DEV_AUTH && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
            Authentication is not configured. Contact your administrator.
          </div>
        )}

        {SHOW_DEV_AUTH && (
          <form
            onSubmit={handleDevSubmit}
            className={
              supabaseReady
                ? "mt-6 border-t border-zinc-800 pt-5"
                : "space-y-3"
            }
          >
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
              Local Dev Token Fallback
            </p>
            <input
              type="text"
              value={devToken}
              onChange={(e) => setDevToken(e.target.value)}
              placeholder="Enter local dev token"
              className="mb-3 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-zinc-100 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-white"
            >
              Continue with Dev Token
            </button>
          </form>
        )}
      </div>
    </main>
  );
}