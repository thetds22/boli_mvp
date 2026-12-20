"use client";

import { useState, type FormEvent } from "react";
import { parseRupeesInputToPaise } from "@/lib/currency";

interface QuickAddItemFormProps {
  disabled: boolean;
  onAddItem: (input: {
    code: string;
    title: string;
    pricePaise: number;
    stockTotal: number;
  }) => Promise<void>;
}

export function QuickAddItemForm({
  disabled,
  onAddItem,
}: QuickAddItemFormProps) {
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [priceRupees, setPriceRupees] = useState("");
  const [stockTotal, setStockTotal] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const pricePaise = parseRupeesInputToPaise(priceRupees);
    if (pricePaise === null) {
      setError("Enter a valid price in ₹ (e.g. 999 or 999.50)");
      return;
    }

    const stock = Number.parseInt(stockTotal, 10);
    if (!Number.isInteger(stock) || stock <= 0) {
      setError("Stock count must be at least 1");
      return;
    }

    setSubmitting(true);
    try {
      await onAddItem({
        code: code.trim().toUpperCase(),
        title: title.trim(),
        pricePaise,
        stockTotal: stock,
      });
      setCode("");
      setTitle("");
      setPriceRupees("");
      setStockTotal("1");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add item");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4"
    >
      <h2 className="mb-3 text-sm font-semibold text-zinc-200">
        Quick-Add Live Item
      </h2>

      {error && (
        <p className="mb-3 rounded-xl bg-red-500/15 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      )}

      <div className="grid grid-cols-3 gap-2">
        <input
          type="text"
          required
          disabled={disabled || submitting}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Code (101)"
          className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm uppercase text-white outline-none focus:border-emerald-500 disabled:opacity-50"
        />
        <input
          type="text"
          inputMode="decimal"
          required
          disabled={disabled || submitting}
          value={priceRupees}
          onChange={(e) => setPriceRupees(e.target.value)}
          placeholder="Price ₹"
          className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500 disabled:opacity-50"
        />
        <input
          type="number"
          min={1}
          required
          disabled={disabled || submitting}
          value={stockTotal}
          onChange={(e) => setStockTotal(e.target.value)}
          placeholder="Stock"
          className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500 disabled:opacity-50"
        />
      </div>

      <div className="mt-2 flex gap-2">
        <input
          type="text"
          required
          disabled={disabled || submitting}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Item title (e.g. Handloom Silk Dupatta)"
          className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={disabled || submitting}
          className="shrink-0 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          {submitting ? "Adding..." : "+ Add"}
        </button>
      </div>
    </form>
  );
}