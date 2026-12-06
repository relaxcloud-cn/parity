import type { StoreApi } from "zustand";
import type { InvoiceRow, MemoryEntry, ReimbursedRecord, SessionSummary } from "../types/agui";
import { type InvoiceUpdatePatch, isLiveBackend, updateInvoiceDetails } from "./agentBridge";
import type { WorkbenchStore } from "./useWorkbenchStore";
import { applyInvoicePatch } from "./workbenchReducers";

type StoreSet = StoreApi<WorkbenchStore>["setState"];
type StoreGet = StoreApi<WorkbenchStore>["getState"];

export function createDataActions(set: StoreSet, get: StoreGet) {
  return {
    saveMemoryRule: async (key: string, content: string) => {
      const trimmedKey = key.trim();
      const trimmedContent = content.trim();
      if (!trimmedKey || !trimmedContent) return false;
      if (!isLiveBackend()) {
        set((s) => ({
          memories: [
            ...s.memories.filter((m) => m.key !== trimmedKey),
            { key: trimmedKey, content: trimmedContent, updated_at: new Date().toISOString() },
          ],
        }));
        return true;
      }
      const resp = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: trimmedKey, content: trimmedContent }),
      });
      if (!resp.ok) return false;
      const data = (await resp.json()) as { memories?: MemoryEntry[] };
      if (Array.isArray(data.memories)) set({ memories: data.memories });
      return true;
    },

    deleteMemoryRule: async (key: string) => {
      if (!isLiveBackend()) {
        set((s) => ({ memories: s.memories.filter((m) => m.key !== key) }));
        return true;
      }
      const resp = await fetch(`/api/memories/${encodeURIComponent(key)}`, { method: "DELETE" });
      if (!resp.ok) return false;
      const data = (await resp.json()) as { memories?: MemoryEntry[] };
      if (Array.isArray(data.memories)) set({ memories: data.memories });
      return true;
    },

    updateInvoiceStatus: async (ids: string[], status: "submitted" | "confirmed") => {
      if (ids.length === 0) return;
      set((s) => ({
        invoices: s.invoices.map((row) => (ids.includes(row.id) ? { ...row, status } : row)),
      }));
      if (!isLiveBackend()) return;
      try {
        const resp = await fetch("/api/invoices/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids, status }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            invoices?: InvoiceRow[];
            reimbursedLedger?: ReimbursedRecord[];
            sessions?: SessionSummary[];
          };
          set((s) => ({
            invoices: Array.isArray(data.invoices) ? data.invoices : s.invoices,
            reimbursedLedger: Array.isArray(data.reimbursedLedger)
              ? data.reimbursedLedger
              : s.reimbursedLedger,
            sessions: Array.isArray(data.sessions) ? data.sessions : s.sessions,
          }));
        }
      } catch {
        await get().hydrateFromBackend();
      }
    },

    updateInvoice: async (patch: InvoiceUpdatePatch) => {
      set((s) => ({
        invoices: s.invoices.map((row) => applyInvoicePatch(row, patch)),
      }));
      if (!isLiveBackend()) return true;
      const updated = await updateInvoiceDetails(patch);
      if (updated) {
        set({ invoices: updated });
        return true;
      }
      await get().hydrateFromBackend();
      return false;
    },
  };
}
