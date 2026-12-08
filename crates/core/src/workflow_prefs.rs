use serde::{Deserialize, Serialize};

fn default_true() -> bool {
    true
}

fn default_print_layout() -> String {
    "2-up".to_string()
}

fn default_fx_mode() -> String {
    "rate".to_string()
}

/// 面向报销业务的流程偏好开关（决定交付主路径、贴票单默认参数、外币口径及替票能力）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(clippy::struct_excessive_bools)]
pub struct WorkflowPreferences {
    /// 是否将飞书审批作为主交付路径（关闭时仅走本地贴票与归档，不注册飞书审批工具与技能）
    #[serde(default = "default_true")]
    pub use_feishu_approval: bool,
    /// 是否需要打印纸质贴票单（纯电子化公司关闭后不再重点推荐打印贴票单）
    #[serde(default = "default_true")]
    pub need_paper_sheet: bool,
    /// 默认贴票单打印拼版："2-up"（A4 每页两张）或 "1-up"（每页一张）
    #[serde(default = "default_print_layout")]
    pub default_print_layout: String,
    /// 默认装订顺序：true = 按贴票单穿插附票；false = 先贴票单后附全部票据
    #[serde(default = "default_true")]
    pub default_print_interleaved: bool,
    /// 外币收据默认折算口径："rate"（按消费日参考汇率）或 "actual"（按实付入账金额）
    #[serde(default = "default_fx_mode")]
    pub default_fx_mode: String,
    /// 是否启用「国内无票支出替票」功能（关闭后隐藏替票入口且不注册替票工具与技能）
    #[serde(default = "default_true")]
    pub enable_substitute_invoices: bool,
}

impl Default for WorkflowPreferences {
    fn default() -> Self {
        Self {
            use_feishu_approval: true,
            need_paper_sheet: true,
            default_print_layout: default_print_layout(),
            default_print_interleaved: true,
            default_fx_mode: default_fx_mode(),
            enable_substitute_invoices: true,
        }
    }
}

/// 内置常见电子发票、餐饮开票、铁路、网约车与差旅平台下载白名单（防 SSRF 同时免去手动配置）
pub const DEFAULT_ALLOWED_DOWNLOAD_DOMAINS: &[&str] = &[
    "jss.com.cn",
    "nuonuo.com",
    "nuonuo.cn",
    "of1.cn",
    "nnfp.cn",
    "e-inv.cn",
    "dzfp.cn",
    "fapiaoer.cn",
    "51fapiao.cn",
    "51fapiao.com",
    "baiwang.com",
    "bwfapiao.com",
    "vpiaotong.com",
    "aisino.com",
    "ele-cloud.com",
    "yonyoucloud.com",
    "piaozone.com",
    "fapiao.com",
    "fapiao.cn",
    "efapiao.cn",
    "wetax.com.cn",
    "keruyun.com",
    "chinaums.com",
    "chinatax.gov.cn",
    "12306.cn",
    "didiglobal.com",
    "didichuxing.com",
    "caocao.cn",
    "t3go.cn",
    "amap.com",
    "ctrip.com",
    "qunar.com",
    "meituan.com",
    "dianping.com",
    "jd.com",
    "alipay.com",
    "weixin.qq.com",
];

pub fn default_allowed_download_domains() -> Vec<String> {
    DEFAULT_ALLOWED_DOWNLOAD_DOMAINS
        .iter()
        .map(|d| (*d).to_string())
        .collect()
}
