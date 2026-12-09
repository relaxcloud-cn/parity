use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

pub use crate::workflow_prefs::WorkflowPreferences;
use uuid::Uuid;

/// 报销大类，严格对应《报销贴票单据模板.xls》的三张表
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InvoiceCategory {
    Daily,         // 日常报销（常驻城市本地交通/日常费用等）
    Travel,        // 差旅报销（外地出差与关联项目费用）
    Entertainment, // 招待费报销（餐饮/客户招待）
    NeedsReview,   // 待人工确认
}

impl InvoiceCategory {
    pub fn display_zh(self) -> &'static str {
        match self {
            Self::Daily => "日常报销",
            Self::Travel => "差旅报销",
            Self::Entertainment => "招待费报销",
            Self::NeedsReview => "待确认",
        }
    }
}

/// 发票来源渠道类型
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InvoiceVendorKind {
    Railway12306,
    Didi,
    NuoNuo,
    GenericVat,
    /// 海外收据 / 水单（无国内增值税发票与 18 位税号，仅按金额、日期与外币折算说明核验）
    ForeignReceipt,
}

/// 单据在工作流中的状态
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InvoiceStatus {
    /// 新导入待审核
    Pending,
    /// 疑似重复，等待用户通过 AG-UI 卡片确认
    DuplicateSuspected,
    /// 用户确认已重复，跳过本次报销
    SkippedDuplicate,
    /// 信息缺失或分类不明确，等待用户确认
    NeedsInput,
    /// 已核对确认，可纳入打印与提单
    Confirmed,
    /// 已提交外部审批
    Submitted,
}

/// 12306 铁路电子客票元数据（用于 180 天内补开票防重 + 出差时间窗口推理）
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RailTicketMeta {
    pub ticket_no: Option<String>,
    pub train_no: String,
    pub from_station: String,
    pub to_station: String,
    pub travel_date: NaiveDate,
    pub seat_class: Option<String>,
}

/// 滴滴 / 网约车行程单元数据（日常报销表要求写明详细行程）
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TaxiItineraryMeta {
    pub city: Option<String>,
    pub start_time: Option<String>,
    pub origin: String,
    pub destination: String,
    pub itinerary_pdf_path: Option<String>,
}

/// 招待费补充信息（招待费申请表必填项）
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EntertainmentMeta {
    pub client_name: Option<String>,
    pub location: Option<String>,
    pub purpose: Option<String>,
    /// 对应模板费用类别：meal/entertainment/transport/lodging/gift/other
    pub sub_type: String,
}

/// 票据角色（严格隔离正常报销票与替票，防止混票）
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InvoiceRole {
    /// 本来就要报销的正常发票 / 海外收据（绝不被自动用于替票凑单）
    #[default]
    Normal,
    /// 无发票的实付支出（待找替票冲抵，不直接计入贴票单/审批汇总金额）
    UninvoicedExpense,
    /// 专门用于顶替无票支出的替票
    Substitute,
}

/// 替票报销金额口径（替票票面允许大于原实付金额）
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SubstituteAmountMode {
    /// 默认按原实际支付金额填报
    #[default]
    ActualPaid,
    /// 按替票票面金额填报
    TicketFace,
}

/// 替票冲抵元数据（记录无票支出与替票的映射、原消费事由及票面/实付金额）
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SubstituteMeta {
    #[serde(default)]
    pub target_expense_ids: Vec<String>,
    pub original_purpose: Option<String>,
    pub actual_paid_cents: Option<i64>,
    pub ticket_face_cents: Option<i64>,
    #[serde(default)]
    pub amount_mode: SubstituteAmountMode,
    pub payment_proof_path: Option<String>,
}

/// 核心发票领域对象
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Invoice {
    pub id: Uuid,
    /// 所属报销批次 ID（对应 `workbench_sessions.thread_id`，按批次隔离导入票据）
    #[serde(default)]
    pub batch_id: Option<String>,
    /// 票据角色：正常报销票 / 无票待替票支出 / 替票
    #[serde(default)]
    pub role: InvoiceRole,
    /// 来源标识（如 `feishu_mail:<message_id>` 或 `local_file:<sha256>`）
    pub source_ref: String,
    pub vendor_kind: InvoiceVendorKind,
    /// 20位全电发票号，或传统电票的发票号码
    pub invoice_number: Option<String>,
    pub invoice_code: Option<String>,
    /// 开票日期（注意：不等同于业务消费日期！）
    pub issue_date: Option<NaiveDate>,
    /// 实际消费/乘车日期（用于出差窗口归类与去重）
    pub service_date: Option<NaiveDate>,
    /// 金额（分，整型避免浮点误差）
    pub amount_cents: i64,
    pub tax_cents: Option<i64>,
    pub seller_name: String,
    pub buyer_name: Option<String>,
    pub buyer_tax_id: Option<String>,
    /// 货物或应税劳务、服务名称
    pub item_name: Option<String>,
    pub category: InvoiceCategory,
    /// 费用类型（对齐飞书审批类型，如交通费/技术研发费/办公费，贴票单按此汇总）
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expense_type: Option<String>,
    pub project_name: Option<String>,
    pub status: InvoiceStatus,
    /// 详细用途与审批说明（用于飞书审批事由与明细）
    pub description: String,
    /// 发票原件路径（PDF/OFD）
    pub file_path: String,
    /// 补充佐证附件路径（如订阅付款截图、消费水单/小票等，与原件一并预览、打印与提交飞书审批）
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extra_attachments: Vec<String>,
    /// 业务指纹（用于跨渠道/补开票去重）
    pub business_fingerprint: String,
    pub rail_meta: Option<RailTicketMeta>,
    pub taxi_meta: Option<TaxiItineraryMeta>,
    pub entertainment_meta: Option<EntertainmentMeta>,
    #[serde(default)]
    pub substitute_meta: Option<SubstituteMeta>,
    /// 提交后的审批单号（如飞书 `instance_code`）
    pub approval_instance_id: Option<String>,
    pub created_at: DateTime<Utc>,
}

impl Invoice {
    /// 仅用于展示或 Excel 数值导出；任何金额计算均应使用整型 `amount_cents`
    #[allow(clippy::cast_precision_loss)]
    pub fn amount_yuan(&self) -> f64 {
        self.amount_cents as f64 / 100.0
    }

    pub fn effective_date(&self) -> Option<NaiveDate> {
        self.service_date.or(self.issue_date)
    }

    /// 发票是否已关联本地原件文件（PDF/OFD/图片）
    #[must_use]
    pub fn has_original_file(&self) -> bool {
        !self.file_path.trim().is_empty() || !self.extra_attachments.is_empty()
    }

    /// 收集本票据关联的全部本地文件路径（主原件 + 行程单 + 补充佐证附件，自动去重）
    #[must_use]
    pub fn all_attachment_paths(&self) -> Vec<&str> {
        let mut out: Vec<&str> = Vec::new();
        let itin = self
            .taxi_meta
            .as_ref()
            .and_then(|t| t.itinerary_pdf_path.as_deref());
        let candidates = std::iter::once(self.file_path.as_str())
            .chain(itin)
            .chain(self.extra_attachments.iter().map(String::as_str));
        for raw in candidates {
            let t = raw.trim();
            if !t.is_empty() && !out.contains(&t) {
                out.push(t);
            }
        }
        out
    }

    /// 从 `source_ref` 或 `description` 中提取云端发票下载链接（如诺诺/百望短链）
    #[must_use]
    pub fn cloud_download_url(&self) -> Option<String> {
        for candidate in [&self.source_ref, &self.description] {
            if let Some(idx) = candidate.find("https://") {
                let tail = &candidate[idx..];
                let end = tail
                    .find(|c: char| {
                        c.is_whitespace() || matches!(c, ')' | ']' | '）' | '，' | ',' | ';')
                    })
                    .unwrap_or(tail.len());
                let url = tail[..end].trim();
                if url.len() > "https://".len() {
                    return Some(url.to_string());
                }
            }
        }
        None
    }
}

/// 历史已提交的报销审批记录（来自飞书审批或其他外部审批系统）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoricalApproval {
    pub instance_id: String,
    pub provider: String,
    pub title: String,
    /// APPROVED / PENDING / REJECTED / CANCELED
    pub status: String,
    pub submitted_at: DateTime<Utc>,
    pub amount_cents: i64,
    pub invoice_number: Option<String>,
    pub business_fingerprint: Option<String>,
    pub summary: String,
}

impl HistoricalApproval {
    /// 只有已通过或审批中的单据才算“已占用”，驳回/撤回的不算重复
    pub fn is_active(&self) -> bool {
        matches!(self.status.as_str(), "APPROVED" | "PENDING")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DedupSeverity {
    /// 强主键命中（发票号 / 电子客票号完全一致）
    ExactKey,
    /// 业务指纹命中（12306 同日期同车次同票价，或滴滴同时间同金额）
    BusinessFingerprint,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DedupMatch {
    pub invoice_id: Uuid,
    pub severity: DedupSeverity,
    pub reason: String,
    pub matched_approval_id: Option<String>,
    pub matched_approval_summary: Option<String>,
    pub matched_invoice_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfile {
    pub name: String,
    pub department: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompanyConfig {
    pub buyer_name: String,
    pub buyer_tax_id: String,
}

pub use crate::workflow_prefs::{
    DEFAULT_ALLOWED_DOWNLOAD_DOMAINS, default_allowed_download_domains,
};

/// 精简静态配置（业务分类习惯与项目映射由 Agent Memory 动态维护，不在此硬编码）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub profile: UserProfile,
    pub company: CompanyConfig,
    #[serde(default = "default_allowed_download_domains")]
    pub allowed_download_domains: Vec<String>,
    #[serde(default)]
    pub workflow: WorkflowPreferences,
}

/// Agent 持久化记忆条目（从用户对话和卡片点击中学习报销习惯、项目映射与常用事由）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MemoryEntry {
    pub key: String,
    pub content: String,
    pub updated_at: DateTime<Utc>,
}

/// 邮箱/来源自由检索条件（由 Agent 按用户自然语言时间段、文件夹、关键词动态构造）
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct MailSearchQuery {
    pub folder: Option<String>,
    pub query: Option<String>,
    pub received_after: Option<NaiveDate>,
    pub received_before: Option<NaiveDate>,
    pub limit: usize,
}

/// 邮件摘要（轻量化，避免把大段正文塞进主控上下文）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MailSummary {
    pub message_id: String,
    pub folder: String,
    pub subject: String,
    pub sender: String,
    pub received_at: DateTime<Utc>,
    pub has_attachments: bool,
}

/// 原始待解析附件
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawAttachment {
    pub source_ref: String,
    pub filename: String,
    pub local_path: String,
}

/// 邮件详情（文本摘要标记为不可信外部数据，供隔离提取器处理）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MailDetail {
    pub summary: MailSummary,
    pub untrusted_snippet: Option<String>,
    pub attachments: Vec<RawAttachment>,
    pub extracted_links: Vec<String>,
}

/// 通用邮箱接入协议（IMAP 推荐，POP3 可选兼容）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MailProtocol {
    Imap,
    Pop3,
}

impl MailProtocol {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Imap => "imap",
            Self::Pop3 => "pop3",
        }
    }

    pub const fn default_port(self, use_tls: bool) -> u16 {
        match (self, use_tls) {
            (Self::Imap, true) => 993,
            (Self::Imap, false) => 143,
            (Self::Pop3, true) => 995,
            (Self::Pop3, false) => 110,
        }
    }
}

/// 单个通用邮箱账户配置（IMAP / POP3，本地安全存储）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MailAccountConfig {
    pub id: String,
    pub label: String,
    pub protocol: MailProtocol,
    pub host: String,
    pub port: u16,
    #[serde(default = "default_true")]
    pub use_tls: bool,
    pub username: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub default_folder: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

const fn default_true() -> bool {
    true
}

/// 邮箱连接器元数据（供 Agent 识别多邮箱能力与文件夹支持）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MailSourceMeta {
    pub account_id: String,
    pub label: String,
    pub provider: String,
    pub supports_folders: bool,
    pub default_folder: Option<String>,
}

/// Agent-Native 发票来源连接器 Trait：支持按时间段/文件夹/关键词自由检索与按需拉取
#[async_trait::async_trait]
pub trait InvoiceSource: Send + Sync {
    fn name(&self) -> &'static str;

    fn account_id(&self) -> String {
        self.name().to_string()
    }

    fn label(&self) -> String {
        self.name().to_string()
    }

    fn provider(&self) -> &'static str {
        if self.name().contains("feishu") {
            "feishu"
        } else {
            self.name()
        }
    }

    fn supports_folders(&self) -> bool {
        true
    }

    fn default_folder(&self) -> Option<String> {
        None
    }

    fn meta(&self) -> MailSourceMeta {
        MailSourceMeta {
            account_id: self.account_id(),
            label: self.label(),
            provider: self.provider().to_string(),
            supports_folders: self.supports_folders(),
            default_folder: self.default_folder(),
        }
    }

    async fn search_messages(&self, query: &MailSearchQuery) -> anyhow::Result<Vec<MailSummary>>;
    async fn read_message(&self, message_id: &str) -> anyhow::Result<MailDetail>;
}

/// 外部审批模板结构定义（供 Agent 组装符合公司自定义表单控件的审批单）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalFormSchema {
    pub approval_code: String,
    pub approval_name: String,
    pub form_json: String,
}

/// 审批系统连接器 Trait（飞书审批只是其中一个实现）
#[async_trait::async_trait]
pub trait ApprovalProvider: Send + Sync {
    fn name(&self) -> &'static str;
    async fn fetch_historical_approvals(&self) -> anyhow::Result<Vec<HistoricalApproval>>;
    async fn submit_invoice_approval(
        &self,
        invoice: &Invoice,
        dry_run: bool,
    ) -> anyhow::Result<String>;

    /// 读取外部审批模板字段定义（默认返回 `None`）
    async fn fetch_approval_schema(&self) -> anyhow::Result<Option<ApprovalFormSchema>> {
        Ok(None)
    }

    /// 批量合并提交多笔发票到同一张审批单（默认降级为首笔提交）
    async fn submit_batch_approval(
        &self,
        invoices: &[Invoice],
        _form_override_json: Option<&str>,
        dry_run: bool,
    ) -> anyhow::Result<String> {
        let Some(first) = invoices.first() else {
            anyhow::bail!("no invoices provided for batch approval");
        };
        self.submit_invoice_approval(first, dry_run).await
    }

    /// 撤回远端审批实例（如飞书审批被打回或填错科目需重提）
    async fn cancel_approval_instance(&self, _instance_code: &str) -> anyhow::Result<()> {
        anyhow::bail!("approval provider does not support remote cancel")
    }
}
