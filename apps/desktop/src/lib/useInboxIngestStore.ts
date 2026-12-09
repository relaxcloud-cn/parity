import { create } from "zustand";
import type { AgUiEvent, InvoiceRow, UploadedAttachment } from "../types/agui";
import { getActiveCloudDownloadSession } from "./cloudDownload";
import { streamInboxChat } from "./inboxApi";
import { TOOL_LABELS } from "./toolDisplay";
import { useWorkbenchStore } from "./useWorkbenchStore";

export interface InboxActivityStep {
  id: string;
  label: string;
  done: boolean;
}

interface QueuedTask {
  prompt: string;
  label: string;
  files: UploadedAttachment[];
}

interface InboxIngestState {
  running: boolean;
  startedAt: number | null;
  elapsedSec: number;
  label: string;
  steps: InboxActivityStep[];
  streamText: string;
  error: string | null;
  collapsed: boolean;
  recentIds: string[];
  latestInvoices: InvoiceRow[] | null;
  queuedCount: number;
  ingestFiles: (files: UploadedAttachment[], note?: string) => Promise<void>;
  runQuickCommand: (instruction: string) => Promise<void>;
  syncMail: () => Promise<void>;
  auditInbox: () => Promise<void>;
  stop: () => void;
  toggleCollapsed: () => void;
  dismiss: () => void;
  clearRecentIds: () => void;
}

let activeAbort: AbortController | null = null;
let elapsedTimer: ReturnType<typeof setInterval> | null = null;
const taskQueue: QueuedTask[] = [];

function stopTimer() {
  if (elapsedTimer) {
    clearInterval(elapsedTimer);
    elapsedTimer = null;
  }
}

export const useInboxIngestStore = create<InboxIngestState>((set, get) => {
  const executeNext = async (task: QueuedTask): Promise<void> => {
    const prevIds = new Set((get().latestInvoices ?? []).map((i) => i.id));
    const startedAt = Date.now();
    stopTimer();
    elapsedTimer = setInterval(() => {
      set({ elapsedSec: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) });
    }, 1000);

    set({
      running: true,
      startedAt,
      elapsedSec: 0,
      label: task.label,
      steps: [],
      streamText: "",
      error: null,
      collapsed: false,
      recentIds: [],
      queuedCount: taskQueue.length,
    });

    const controller = new AbortController();
    activeAbort = controller;

    const handleEvent = (ev: AgUiEvent) => {
      if (ev.type === "STATE_SNAPSHOT" && Array.isArray(ev.snapshot.inboxInvoices)) {
        const list = ev.snapshot.inboxInvoices as InvoiceRow[];
        useWorkbenchStore.getState().setInboxCount(list.length);
        const added = list.filter((i) => !prevIds.has(i.id)).map((i) => i.id);
        set((s) => ({
          latestInvoices: list,
          recentIds: added.length > 0 ? added : s.recentIds,
        }));
        return;
      }
      if (ev.type === "TOOL_CALL_START") {
        const stepLabel = TOOL_LABELS[ev.tool_name] ?? ev.tool_name;
        set((s) => ({
          steps: [...s.steps, { id: ev.tool_call_id, label: stepLabel, done: false }],
        }));
        return;
      }
      if (ev.type === "TOOL_CALL_END") {
        set((s) => ({
          steps: s.steps.map((st) => (st.id === ev.tool_call_id ? { ...st, done: true } : st)),
        }));
        return;
      }
      if (ev.type === "TEXT_MESSAGE_CONTENT") {
        set((s) => ({ streamText: s.streamText + ev.delta }));
      }
    };

    try {
      await streamInboxChat(
        [{ role: "user", content: task.prompt }],
        task.files,
        handleEvent,
        controller.signal,
      );
      set((s) => ({
        running: false,
        steps: s.steps.map((st) => ({ ...st, done: true })),
      }));
    } catch (err) {
      if (controller.signal.aborted) {
        set((s) => ({
          running: false,
          steps: s.steps.map((st) => ({ ...st, done: true })),
          streamText: s.streamText || "已手动停止解析。",
        }));
      } else {
        set({
          running: false,
          error: err instanceof Error ? err.message : "自动解析失败",
        });
      }
    } finally {
      activeAbort = null;
      stopTimer();
      const next = taskQueue.shift();
      set({ queuedCount: taskQueue.length });
      if (next && !controller.signal.aborted) {
        void executeNext(next);
      }
    }
  };

  const enqueueOrRun = async (prompt: string, label: string, files: UploadedAttachment[] = []) => {
    const task: QueuedTask = { prompt, label, files };
    if (get().running) {
      taskQueue.push(task);
      set({ queuedCount: taskQueue.length });
      return;
    }
    await executeNext(task);
  };

  return {
    running: false,
    startedAt: null,
    elapsedSec: 0,
    label: "",
    steps: [],
    streamText: "",
    error: null,
    collapsed: false,
    recentIds: [],
    latestInvoices: null,
    queuedCount: 0,

    ingestFiles: async (files, note) => {
      if (files.length === 0) return;
      const noteSuffix = note?.trim() ? `\n用户补充说明：${note.trim()}` : "";
      const activeCloud = getActiveCloudDownloadSession();
      if (activeCloud) {
        const prompt = `我刚下载了云端发票原件（对应票据 ID ${activeCloud.invoiceId}，商户「${activeCloud.vendor}」），请解析附件并更新该票据的真实金额、发票号、费用类型与摘要，不要重复建新票。${noteSuffix}`;
        await enqueueOrRun(prompt, `解析 ${files.length} 份云端原件`, files);
        return;
      }
      const prompt = `请自动解析我刚刚存入待报销票夹的票据或截图：提取真实日期、商户、金额、发票号与费用类型，完成行程单配对与历史查重并入夹。若命中重复报销，必须保留该票并设为 duplicate_suspected（疑似重复）。完成后简要列出每张票据的解析结果与注意点。${noteSuffix}`;
      await enqueueOrRun(prompt, `解析 ${files.length} 份票据`, files);
    },

    runQuickCommand: async (instruction) => {
      const trimmed = instruction.trim();
      if (!trimmed) return;
      await enqueueOrRun(
        `${trimmed}\n（请直接更新待报销票夹中的对应票据，完成后简要说明改动。）`,
        "按指令更新票夹",
        [],
      );
    },

    syncMail: async () => {
      const prompt =
        "请从已配置的邮箱拉取近期尚未入夹的发票与行程单附件，自动解析、配对并防重后存入待报销票夹。若命中重复，状态设为 duplicate_suspected。完成后简要总结本次拉取到的票据。";
      await enqueueOrRun(prompt, "拉取邮箱新票", []);
    },

    auditInbox: async () => {
      const prompt =
        "请对当前待报销票夹里的票据执行一次整理：核对去重（命中重复的标记为 duplicate_suspected）、补全缺失的费用类型与配对关系，完成后简要汇报整理结果。";
      await enqueueOrRun(prompt, "整理与查重", []);
    },

    stop: () => {
      taskQueue.length = 0;
      set({ queuedCount: 0 });
      activeAbort?.abort();
    },
    toggleCollapsed: () => set((s) => ({ collapsed: !s.collapsed })),
    dismiss: () => set({ label: "", steps: [], streamText: "", error: null, collapsed: false }),
    clearRecentIds: () => set({ recentIds: [] }),
  };
});
