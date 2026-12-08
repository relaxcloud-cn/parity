import { describe, expect, it } from "vitest";
import { isTauriRuntime, resolveBackendUrl } from "./backendUrl";
import { applyCardMutation } from "./workbenchReducers";

describe("backendUrl helpers", () => {
  it("keeps relative API URLs unchanged outside Tauri runtime", () => {
    expect(isTauriRuntime()).toBe(false);
    expect(resolveBackendUrl("/api/artifacts/out.pdf")).toBe("/api/artifacts/out.pdf");
    expect(resolveBackendUrl("https://example.com/a.pdf")).toBe("https://example.com/a.pdf");
    expect(resolveBackendUrl("")).toBe("");
  });
});

describe("applyCardMutation", () => {
  const sample = [
    {
      id: "inv-1",
      serviceDate: "2026-10-12",
      vendor: "示例出行",
      description: "打车",
      amountYuan: "64.20",
      category: "daily" as const,
      status: "pending" as const,
      hasItinerary: true,
    },
  ];

  it("marks duplicate invoices as skipped_duplicate", () => {
    const next = applyCardMutation(sample, {
      card_id: "c1",
      action: "skip_duplicate",
      payload: { invoiceId: "inv-1" },
    });
    expect(next[0]?.status).toBe("skipped_duplicate");
  });

  it("confirms classification category and status", () => {
    const next = applyCardMutation(sample, {
      card_id: "c2",
      action: "confirm_classify",
      payload: { invoiceId: "inv-1", category: "travel" },
    });
    expect(next[0]?.category).toBe("travel");
    expect(next[0]?.status).toBe("confirmed");
  });
});
