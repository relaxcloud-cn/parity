import { Mail, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { testMailAccount, updateSettings } from "../../lib/settingsApi";
import type { MailAccountSettings, MailAccountUpdate, SettingsPayload } from "../../types/settings";
import { MailAccountEditor } from "./MailAccountEditor";

interface MailAccountsSettingsCardProps {
  accounts: MailAccountSettings[];
  disabled: boolean;
  onUpdated: (next: SettingsPayload) => void;
  onNotice: (kind: "success" | "error", text: string) => void;
}

function toUpdate(acc: MailAccountSettings): MailAccountUpdate {
  return {
    id: acc.id,
    label: acc.label,
    protocol: acc.protocol,
    host: acc.host,
    port: acc.port,
    useTls: acc.useTls,
    username: acc.username,
    defaultFolder: acc.defaultFolder ?? "",
    enabled: acc.enabled,
  };
}

function createEmptyDraft(index: number): MailAccountUpdate {
  return {
    id: `mail_${Date.now().toString(36)}_${index}`,
    label: "QQ 邮箱",
    protocol: "imap",
    host: "imap.qq.com",
    port: 993,
    useTls: true,
    username: "",
    password: "",
    defaultFolder: "INBOX",
    enabled: true,
  };
}

export function MailAccountsSettingsCard({
  accounts,
  disabled,
  onUpdated,
  onNotice,
}: MailAccountsSettingsCardProps) {
  const [draft, setDraft] = useState<MailAccountUpdate | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const persistList = async (nextList: MailAccountUpdate[], successText: string) => {
    setSaving(true);
    try {
      const updated = await updateSettings({ mailAccounts: nextList });
      onUpdated(updated);
      onNotice("success", successText);
      setDraft(null);
      setEditingId(null);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "保存邮箱配置失败");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraft = () => {
    if (!draft) return;
    if (!draft.host.trim() || !draft.username.trim()) {
      onNotice("error", "请填写邮件服务器地址与邮箱账号");
      return;
    }
    const existing = accounts.map(toUpdate);
    const nextList = editingId
      ? existing.map((item) => (item.id === editingId ? draft : item))
      : [...existing, draft];
    void persistList(nextList, "通用邮箱配置已保存并立即生效");
  };

  const handleToggle = (acc: MailAccountSettings) => {
    const nextList = accounts.map((item) =>
      item.id === acc.id ? { ...toUpdate(item), enabled: !item.enabled } : toUpdate(item),
    );
    void persistList(nextList, acc.enabled ? `已停用 ${acc.label}` : `已启用 ${acc.label}`);
  };

  const handleDelete = (acc: MailAccountSettings) => {
    const nextList = accounts.filter((item) => item.id !== acc.id).map(toUpdate);
    void persistList(nextList, `已移除邮箱 ${acc.label}`);
  };

  const handleTest = async () => {
    if (!draft) return;
    setTesting(true);
    try {
      const res = await testMailAccount(draft);
      onNotice("success", res.message);
    } catch (err) {
      onNotice("error", err instanceof Error ? err.message : "连接测试失败");
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className="apple-surface rounded-[22px] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/10 text-[#0071e3]">
            <Mail className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
              通用收票邮箱（IMAP / POP3）
            </h3>
            <p className="text-[11.5px] text-[#6e6e73]">
              可选接入 QQ、163、企业邮、Gmail 等邮箱，支持多账户按时间范围检索发票。
            </p>
          </div>
        </div>
        {!draft && (
          <button
            type="button"
            disabled={disabled || saving}
            onClick={() => {
              setEditingId(null);
              setDraft(createEmptyDraft(accounts.length + 1));
            }}
            className="apple-ease inline-flex shrink-0 items-center gap-1 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0077ed] active:scale-[0.97] disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            添加邮箱
          </button>
        )}
      </div>

      {accounts.length > 0 && (
        <div className="mt-3.5 divide-y divide-black/[0.05] rounded-2xl bg-[#f5f5f7]/75 px-4 text-[12px]">
          {accounts.map((acc) => (
            <div key={acc.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${acc.enabled ? "bg-[#1d7a36]" : "bg-[#86868b]"}`}
                />
                <span className="truncate font-medium text-[#1d1d1f]">
                  {acc.label || acc.username}
                </span>
                <span className="rounded bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-medium uppercase text-[#424245]">
                  {acc.protocol}
                </span>
                <span className="truncate text-[#6e6e73]">{acc.username}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={disabled || saving}
                  onClick={() => handleToggle(acc)}
                  className="rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] text-[#424245] hover:bg-[#f5f5f7]"
                >
                  {acc.enabled ? "停用" : "启用"}
                </button>
                <button
                  type="button"
                  disabled={disabled || saving}
                  onClick={() => {
                    setEditingId(acc.id);
                    setDraft({ ...toUpdate(acc), password: "" });
                  }}
                  className="rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] text-[#424245] hover:bg-[#f5f5f7]"
                >
                  编辑
                </button>
                <button
                  type="button"
                  disabled={disabled || saving}
                  onClick={() => handleDelete(acc)}
                  className="rounded-full border border-black/[0.08] bg-white p-1 text-[#86868b] hover:text-[#d70015]"
                  aria-label="删除邮箱"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {draft && (
        <MailAccountEditor
          draft={draft}
          isEditing={editingId !== null}
          saving={saving}
          testing={testing}
          onChange={setDraft}
          onCancel={() => {
            setDraft(null);
            setEditingId(null);
          }}
          onTest={() => void handleTest()}
          onSave={handleSaveDraft}
        />
      )}
    </section>
  );
}
