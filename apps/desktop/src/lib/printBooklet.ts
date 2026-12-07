import { isLiveBackend, isTauriRuntime } from "./agentBridge";
import { resolveBackendUrl } from "./backendUrl";

export interface BookletSectionInput {
  invoiceIds: string[];
  sheetElement: HTMLElement | null;
}

function serializeSheetDom(root: HTMLElement | null): string | undefined {
  if (!root) return undefined;
  const clone = root.cloneNode(true) as HTMLElement;
  const origInputs = root.querySelectorAll("input, textarea");
  const cloneInputs = clone.querySelectorAll("input, textarea");
  origInputs.forEach((orig, idx) => {
    const target = cloneInputs[idx];
    if (!target) return;
    const val = (orig as HTMLInputElement | HTMLTextAreaElement).value ?? "";
    const span = document.createElement("span");
    span.className = target.className;
    span.style.whiteSpace = "pre-wrap";
    span.style.display = "block";
    span.textContent = val;
    target.replaceWith(span);
  });
  return clone.innerHTML;
}

function buildPayloadSections(sections: BookletSectionInput[]) {
  return sections
    .map((sec) => ({
      ids: sec.invoiceIds,
      sheetHtml: serializeSheetDom(sec.sheetElement),
    }))
    .filter((sec) => sec.ids.length > 0 || Boolean(sec.sheetHtml));
}

export async function generateBookletSectionsPdf({
  sections,
  includeOriginals = true,
  savePaper = true,
  openInOs = false,
}: {
  sections: BookletSectionInput[];
  includeOriginals?: boolean;
  savePaper?: boolean;
  openInOs?: boolean;
}): Promise<string | null> {
  const payloadSections = buildPayloadSections(sections);
  if (payloadSections.length === 0) return null;

  if (!isLiveBackend()) return null;
  try {
    const resp = await fetch("/api/invoices/print-booklet-pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sections: payloadSections, includeOriginals, savePaper, openInOs }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { pdfUrl?: string };
    return data.pdfUrl ? resolveBackendUrl(data.pdfUrl) : null;
  } catch {
    return null;
  }
}

export async function printBookletSectionsPdf({
  sections,
  includeOriginals = true,
  savePaper = true,
}: {
  sections: BookletSectionInput[];
  includeOriginals?: boolean;
  savePaper?: boolean;
}): Promise<boolean> {
  const payloadSections = buildPayloadSections(sections);
  if (payloadSections.length === 0) return false;

  if (!isLiveBackend()) {
    window.print();
    return false;
  }

  if (isTauriRuntime()) {
    const pdfUrl = await generateBookletSectionsPdf({
      sections,
      includeOriginals,
      savePaper,
      openInOs: true,
    });
    if (!pdfUrl) {
      window.print();
      return false;
    }
    return true;
  }

  const win = window.open("about:blank", "_blank");
  try {
    const pdfUrl = await generateBookletSectionsPdf({ sections, includeOriginals, savePaper });
    if (!pdfUrl) {
      win?.close();
      window.print();
      return false;
    }
    if (win) {
      win.location.href = pdfUrl;
    } else {
      window.location.href = pdfUrl;
    }
    return true;
  } catch {
    win?.close();
    window.print();
    return false;
  }
}

export async function printBookletPdf({
  invoiceIds,
  sheetElement,
  includeOriginals = true,
  savePaper = true,
}: {
  invoiceIds: string[];
  sheetElement: HTMLElement | null;
  includeOriginals?: boolean;
  savePaper?: boolean;
}): Promise<boolean> {
  return printBookletSectionsPdf({
    sections: [{ invoiceIds, sheetElement }],
    includeOriginals,
    savePaper,
  });
}
