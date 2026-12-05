import { FileText, Printer } from "lucide-react";
import { useWorkbenchStore } from "../lib/useWorkbenchStore";

export function PreviewDrawer() {
  const { invoices, selectedInvoiceId, previewMode, setPreviewMode } = useWorkbenchStore();
  const current = invoices.find((i) => i.id === selectedInvoiceId) ?? invoices[0];

  return (
    <aside className="flex h-full flex-col bg-white">
      <div className="no-print flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setPreviewMode("invoice")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
              previewMode === "invoice"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            原票详情
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode("sheet")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
              previewMode === "sheet"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Printer className="h-3.5 w-3.5" />
            贴票单 1:1 预览
          </button>
        </div>
        {previewMode === "sheet" && (
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
          >
            直接打印
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {previewMode === "invoice" ? (
          current ? (
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-sm font-semibold text-slate-900">{current.vendor}</div>
                <div className="mt-1 font-mono text-lg font-bold text-indigo-700">
                  ¥{current.amountYuan}
                </div>
                <dl className="mt-3 space-y-1.5 text-slate-600">
                  <div className="flex justify-between">
                    <dt>消费日期</dt>
                    <dd className="font-mono text-slate-900">{current.serviceDate}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>发票号码</dt>
                    <dd className="font-mono text-slate-900">{current.invoiceNumber ?? "-"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>行程单附件</dt>
                    <dd className="text-slate-900">
                      {current.hasItinerary ? "已配对 ✓" : "无 / 不适用"}
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 rounded-lg bg-white p-2.5 text-slate-700 border border-slate-200/70">
                  {current.description}
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              请在中间台账选择一张发票查看详情。
            </div>
          )
        ) : (
          <div className="rounded-lg border border-slate-800 p-4 text-xs text-slate-900">
            <h3 className="text-center text-sm font-bold tracking-widest">费用报销单</h3>
            <div className="mt-2 grid grid-cols-3 border-b border-slate-400 pb-1.5 text-[11px]">
              <span>姓名：张三</span>
              <span>部门：技术部</span>
              <span>日期：2026-11-30</span>
            </div>
            <table className="mt-2 w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-400 px-2 py-1 text-left">用途（明细）</th>
                  <th className="border border-slate-400 px-2 py-1 text-right">金额</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-400 px-2 py-1">
                    公司 → 示例高铁站（滴滴，附行程单）
                  </td>
                  <td className="border border-slate-400 px-2 py-1 text-right font-mono">42.50</td>
                </tr>
                <tr>
                  <td className="border border-slate-400 px-2 py-1">&nbsp;</td>
                  <td className="border border-slate-400 px-2 py-1">&nbsp;</td>
                </tr>
                <tr>
                  <td className="border border-slate-400 px-2 py-1">&nbsp;</td>
                  <td className="border border-slate-400 px-2 py-1">&nbsp;</td>
                </tr>
                <tr>
                  <td className="border border-slate-400 px-2 py-1">&nbsp;</td>
                  <td className="border border-slate-400 px-2 py-1">&nbsp;</td>
                </tr>
                <tr className="font-semibold">
                  <td className="border border-slate-400 px-2 py-1">金额合计</td>
                  <td className="border border-slate-400 px-2 py-1 text-right font-mono">42.50</td>
                </tr>
              </tbody>
            </table>
            <div className="mt-2 text-[11px]">部门负责人（签字）：__________________</div>
            <p className="mt-2 text-[10px] text-slate-500">
              注：此表可报销交通费、日常费用等。交通费要写明详细行程。滴滴发票需提供行程单。
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
