export type SlashLocalAction = "new_session" | "open_print" | "open_settings";

export interface SlashCommand {
  command: string;
  aliases: string[];
  label: string;
  description: string;
  group: "workflow" | "shortcut";
  argHint?: string;
  kind: "prompt" | "action";
  action?: SlashLocalAction;
  buildPrompt?: (arg: string) => string;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    command: "/sync",
    aliases: ["同步", "邮箱", "mail"],
    label: "同步邮箱票据",
    description: "检索企业邮箱发票并执行合规与重复报销核验",
    group: "workflow",
    argHint: "如：近7天 / 11月",
    kind: "prompt",
    buildPrompt: (arg) =>
      arg
        ? `同步企业邮箱中「${arg}」的发票并执行合规与重复报销核验`
        : "同步近 30 日企业邮箱发票并执行合规与重复报销核验",
  },
  {
    command: "/dedup",
    aliases: ["查重", "去重", "核验"],
    label: "重复报销核验",
    description: "对当前批次票据执行跨期与历史台账重复核验",
    group: "workflow",
    kind: "prompt",
    buildPrompt: (arg) =>
      arg
        ? `核验当前票据是否存在重复报销（重点关注：${arg}）`
        : "核验当前批次票据是否存在重复报销，并列出需确认的疑似重复项",
  },
  {
    command: "/taxi",
    aliases: ["打车", "滴滴", "行程单"],
    label: "补齐网约车行程单",
    description: "检索并匹配缺失的滴滴/网约车行程单附件",
    group: "workflow",
    kind: "prompt",
    buildPrompt: (arg) =>
      arg
        ? `检索并补齐网约车缺失的行程单（范围：${arg}）`
        : "检查当前网约车发票并检索补齐缺失的行程单",
  },
  {
    command: "/pack",
    aliases: ["打包", "贴票单", "归档"],
    label: "生成贴票单与归档",
    description: "汇总可报销票据并生成报销贴票单与归档包",
    group: "workflow",
    kind: "prompt",
    buildPrompt: (arg) =>
      arg
        ? `汇总当前可报销票据生成贴票单与归档（说明：${arg}）`
        : "汇总当前可报销票据，生成报销贴票单与明细归档",
  },
  {
    command: "/approve",
    aliases: ["审批", "提单", "预览"],
    label: "生成审批单预览",
    description: "汇总可报销票据生成提交前核对确认卡",
    group: "workflow",
    kind: "prompt",
    buildPrompt: (arg) =>
      arg
        ? `为当前可报销票据生成审批单预览，供提交前逐笔核对（备注：${arg}）`
        : "为当前可报销票据生成审批单预览，供提交前逐笔核对",
  },
  {
    command: "/bootstrap",
    aliases: ["冷启动", "历史审批", "习惯"],
    label: "同步历史审批习惯",
    description: "同步历史报销审批台账并提炼个人归类规则",
    group: "workflow",
    kind: "prompt",
    buildPrompt: () => "同步飞书历史报销审批到本地底库并提炼我的分类习惯",
  },
  {
    command: "/fx",
    aliases: ["汇率", "换算", "外币"],
    label: "实时汇率折算",
    description: "按实时或消费当日汇率将外币精确折算为人民币",
    group: "workflow",
    argHint: "如：49.5 USD / 8500 JPY",
    kind: "prompt",
    buildPrompt: (arg) =>
      arg
        ? `请调用 fx_convert 工具按实时参考汇率将「${arg}」精确折算为人民币，并给出汇率日期与明细`
        : "请帮我查询当前常用海外报销币种（USD、EUR、JPY、HKD）的实时人民币参考汇率",
  },
  {
    command: "/profile",
    aliases: ["抬头", "档案", "个人"],
    label: "核对个人与开票抬头",
    description: "查看或更新报销人姓名、部门与公司开票抬头",
    group: "workflow",
    kind: "prompt",
    buildPrompt: (arg) =>
      arg
        ? `请帮我更新个人与开票抬头信息：${arg}`
        : "请展示我当前的个人与开票抬头信息，如需修改请提供确认卡片",
  },
  {
    command: "/skill:reconcile-and-pack",
    aliases: ["skill", "剧本", "全量对账"],
    label: "加载剧本：全量对账打包",
    description: "显式加载 reconcile-and-pack 剧本执行端到端对账与打包",
    group: "workflow",
    argHint: "如：11月",
    kind: "prompt",
    buildPrompt: (arg) =>
      arg
        ? `请先加载 reconcile-and-pack 技能剧本，并按规范处理：${arg}`
        : "请先加载 reconcile-and-pack 技能剧本，按规范对当前批次执行对账与打包",
  },
  {
    command: "/skill:foreign-receipts",
    aliases: ["海外", "国外", "收据"],
    label: "加载剧本：海外收据报销",
    description: "显式加载 foreign-receipts 剧本处理境外无税号收据",
    group: "workflow",
    argHint: "可选补充汇率或说明",
    kind: "prompt",
    buildPrompt: (arg) =>
      arg
        ? `请先加载 foreign-receipts 技能剧本，并按规范处理海外收据：${arg}`
        : "请先加载 foreign-receipts 技能剧本，按规范处理当前海外收据",
  },
  {
    command: "/new",
    aliases: ["新建", "新批次"],
    label: "新建核验批次",
    description: "开启一个全新的报销核验对话批次",
    group: "shortcut",
    kind: "action",
    action: "new_session",
  },
  {
    command: "/print",
    aliases: ["打印", "单据"],
    label: "打开贴票单打印预览",
    description: "在工作台内打开 A4 报销贴票单打印预览与打印",
    group: "shortcut",
    kind: "action",
    action: "open_print",
  },
  {
    command: "/settings",
    aliases: ["设置", "偏好", "飞书"],
    label: "打开偏好设置",
    description: "切换到偏好设置（飞书扫码连接、引擎与抬头）",
    group: "shortcut",
    kind: "action",
    action: "open_settings",
  },
];

export function filterSlashCommands(rawInput: string): SlashCommand[] {
  const trimmed = rawInput.trimStart();
  if (!trimmed.startsWith("/") || trimmed.includes(" ")) {
    return [];
  }
  const query = trimmed.slice(1).toLowerCase();
  if (!query) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (cmd) =>
      cmd.command.slice(1).toLowerCase().includes(query) ||
      cmd.label.toLowerCase().includes(query) ||
      cmd.aliases.some((a) => a.toLowerCase().includes(query)),
  );
}

export type ResolvedSlash =
  | { kind: "action"; action: SlashLocalAction }
  | { kind: "prompt"; prompt: string };

export function resolveSlashCommand(rawInput: string): ResolvedSlash | null {
  const trimmed = rawInput.trim();
  if (!trimmed.startsWith("/")) return null;
  const spaceIdx = trimmed.indexOf(" ");
  const token = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const arg = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx + 1).trim();

  if (token.startsWith("/skill:")) {
    const skillName = token.slice("/skill:".length).trim();
    if (skillName.length > 0) {
      const prompt = arg
        ? `请先调用 load_skill 加载「${skillName}」技能剧本，并严格按其规范处理：${arg}`
        : `请先调用 load_skill 加载「${skillName}」技能剧本，并按其规范指导当前任务`;
      return { kind: "prompt", prompt };
    }
  }

  const matched = SLASH_COMMANDS.find(
    (cmd) =>
      cmd.command.toLowerCase() === token ||
      cmd.aliases.some((a) => `/${a.toLowerCase()}` === token),
  );
  if (!matched) return null;

  if (matched.kind === "action" && matched.action) {
    return { kind: "action", action: matched.action };
  }
  if (matched.buildPrompt) {
    return { kind: "prompt", prompt: matched.buildPrompt(arg) };
  }
  return null;
}
