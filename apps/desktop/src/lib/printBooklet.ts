import { isLiveBackend } from "./agentBridge";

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

export async function printBookletSectionsPdf({
  sections,
  includeOriginals = true,
  savePaper = true,
}: {
  sections: BookletSectionInput[];
  includeOriginals?: boolean;
  savePaper?: boolean;
}): Promise<boolean> {
  if (!isLiveBackend()) {
    window.print();
    return false;
  }

  const payloadSections = sections
    .map((sec) => ({
      ids: sec.invoiceIds,
      sheetHtml: serializeSheetDom(sec.sheetElement),
    }))
    .filter((sec) => sec.ids.length > 0 || Boolean(sec.sheetHtml));
  if (payloadSections.length === 0) return false;

  const win = window.open("about:blank", "_blank");
  try {
    const resp = await fetch("/api/invoices/print-booklet-pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sections: payloadSections, includeOriginals, savePaper }),
    });
    if (!resp.ok) {
      win?.close();
      window.print();
      return false;
    }
    const data = (await resp.json()) as { pdfUrl?: string };
    if (!data.pdfUrl) {
      win?.close();
      window.print();
      return false;
    }
    if (win) {
      win.location.href = data.pdfUrl;
    } else {
      window.location.href = data.pdfUrl;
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
