import { Download, ExternalLink, FileSpreadsheet, Package, Printer } from "lucide-react";
import { useRef, useState } from "react";
import { useWorkbenchStore } from "../../lib/useWorkbenchStore";
import type { InvoiceCategory } from "../../types/agui";

type SheetTab = Exclude<InvoiceCategory, "needs_review">;

const SHEET_TABS: { key: SheetTab; label: string; sheetName: string; rule: string }[] = [
  {
    key: "daily",
    label: "日常费用",
    sheetName: "费用报销单",
    rule: "每页 3 份独立单据 · 每单 4 行明细 · 网约车须附行程单",
  },
  {
    key: "travel",
    label: "差旅费用",
    sheetName: "差旅费报销表",
    rule: "按归属项目汇总 · 每页 2 行明细 · 自动核算附单据张数",
  },
  {
    key: "entertainment",
    label: "业务招待费",
    sheetName: "招待费申请表",
    rule: "单笔事项对应单张申请表 · 6 类费用矩阵自动合计",
  },
];

export function PrintCenterView() {
  const { invoices, artifacts, startPrompt, setActiveNav } = useWorkbenchStore();
  const [tab, setTab] = useState<SheetTab>("daily");
  const [layout, setLayout] = useState<"2up" | "1up">("2up");
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const htmlSheet = artifacts.find((a) => a.kind === "html");
  const xlsxFile = artifacts.find((a) => a.kind === "xlsx");
  const zipFile = artifacts.find((a) => a.kind === "zip");

  const handlePrint = () => {
    const win = iframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
    } else {
      window.print();
    }
  };

  const activeTabMeta = SHEET_TABS.find((t) => t.key === tab) ?? SHEET_TABS[0];
  const matched = invoices.filter(
    (i) => i.category === tab && (i.status === "confirmed" || i.status === "submitted"),
  );

  return (
    <div className="apple-enter flex h-full flex-col gap-3.5 overflow-hidden">
      <div className="no-print apple-surface flex flex-wrap items-center justify-between gap-3 rounded-[20px] px-4 py-3">
        <div className="flex rounded-[12px] bg-black/[0.05] p-0.5">
          {SHEET_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`apple-ease rounded-[10px] px-3.5 py-1.5 text-[12px] font-medium ${
                tab === t.key
                  ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                  : "text-[#6e6e73] hover:text-[#1d1d1f]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-full bg-black/[0.05] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setLayout("2up")}
              className={`apple-ease rounded-full px-3 py-1 font-medium ${
                layout === "2up"
                  ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                  : "text-[#6e6e73]"
              }`}
            >
              A4 每页两张
            </button>
            <button
              type="button"
              onClick={() => setLayout("1up")}
              className={`apple-ease rounded-full px-3 py-1 font-medium ${
                layout === "1up"
                  ? "bg-white text-[#1d1d1f] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                  : "text-[#6e6e73]"
              }`}
            >
              A4 每页一张
            </button>
          </div>
          {xlsxFile && (
            <a
              href={xlsxFile.url}
              download={xlsxFile.name}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#1d7a46]" />
              下载 Excel
            </a>
          )}
          {zipFile && (
            <a
              href={zipFile.url}
              download={zipFile.name}
              className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
            >
              <Package className="h-3.5 w-3.5 text-[#0071e3]" />
              下载归档 ZIP
            </a>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveNav("workbench");
              void startPrompt("为当前可报销票据生成贴票单、报销明细汇总表与票据归档包");
            }}
            className="apple-ease inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] active:scale-[0.98]"
          >
            <Download className="h-3.5 w-3.5 text-[#6e6e73]" />
            重新生成打印包
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="apple-ease inline-flex items-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-1.5 text-[12px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.98]"
          >
            <Printer className="h-3.5 w-3.5" />
            打印单据
          </button>
        </div>
      </div>

      <div className="grid flex-1 grid-cols-[320px_1fr] gap-3.5 overflow-hidden">
        <div className="no-print apple-surface flex flex-col overflow-hidden rounded-[20px] p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#1d1d1f]">已纳入单据</h3>
            <span className="apple-num rounded-full bg-black/[0.05] px-2 py-0.5 text-[11px] font-medium text-[#6e6e73]">
              {matched.length} 份
            </span>
          </div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#86868b]">
            {activeTabMeta?.rule}
          </p>
          <div className="mt-3.5 flex-1 space-y-1.5 overflow-y-auto">
            {matched.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-black/[0.08] bg-[#f5f5f7]/60 p-5 text-center text-[12px] text-[#86868b]">
                当前类别暂无可报销票据，请先在「报销工作台」完成核验与归类。
              </div>
            ) : (
              matched.map((row) => (
                <div
                  key={row.id}
                  className="rounded-[14px] border border-black/[0.05] bg-[#f5f5f7]/70 p-3 text-[12px]"
                >
                  <div className="flex justify-between font-medium text-[#1d1d1f]">
                    <span className="truncate">{row.vendor}</span>
                    <span className="apple-num font-semibold">¥{row.amountYuan}</span>
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[#86868b]">
                    {row.serviceDate} · {row.description}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="apple-surface flex flex-col overflow-hidden rounded-[20px]">
          {htmlSheet ? (
            <>
              <div className="no-print flex items-center justify-between border-b border-black/[0.05] px-5 py-2.5 text-[12px] text-[#6e6e73]">
                <span className="font-medium text-[#1d1d1f]">
                  {htmlSheet.name} · A4 1:1 真实贴票单
                </span>
                <a
                  href={htmlSheet.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#0071e3] hover:underline"
                >
                  新标签页打开
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
              <iframe
                ref={iframeRef}
                title="报销贴票单 A4 预览"
                src={htmlSheet.url}
                className="h-full w-full flex-1 border-0 bg-white"
              />
            </>
          ) : (
            <div className="flex flex-1 flex-col overflow-auto p-7">
              <div className="mx-auto w-full max-w-2xl rounded-2xl border border-black/[0.12] bg-white p-7 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
                <h2 className="text-center text-[16px] font-semibold tracking-[0.2em] text-[#1d1d1f]">
                  {activeTabMeta?.sheetName}
                </h2>
                <p className="mt-1.5 text-center text-[11.5px] text-[#86868b]">
                  A4 标准比例预览 · 拼版规格：{layout === "2up" ? "每页两张（推荐）" : "每页一张"}
                </p>
                <div className="mt-6 rounded-2xl border border-dashed border-black/[0.09] bg-[#f5f5f7]/60 px-6 py-12 text-center text-[12px] text-[#6e6e73]">
                  完成票据核验并生成贴票单后，此处将呈现标准 A4 排版单据供核对与打印。
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
