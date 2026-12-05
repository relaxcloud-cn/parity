const CN_DIGITS = ["零", "壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"];
const CN_UNITS = ["", "拾", "佰", "仟"];
const CN_BIG = ["", "万", "亿"];

export function parseCents(raw: string): number {
  const n = Number(raw.replace(/[,¥￥\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

export function fmtCents(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

function formatFourDigits(grp: number): string {
  let out = "";
  let g = grp;
  let zeroPending = false;
  for (let i = 0; i < 4 && g > 0; i++) {
    const d = g % 10;
    if (d === 0) {
      if (out.length > 0) zeroPending = true;
    } else {
      out = `${CN_DIGITS[d]}${CN_UNITS[i]}${zeroPending ? "零" : ""}${out}`;
      zeroPending = false;
    }
    g = Math.floor(g / 10);
  }
  return out;
}

function formatYuanPart(yuan: number): string {
  if (yuan <= 0) return "";
  let head = "";
  let n = yuan;
  let bigIdx = 0;
  let needZero = false;
  while (n > 0) {
    const grp = n % 10000;
    if (grp > 0) {
      head = `${formatFourDigits(grp)}${CN_BIG[bigIdx]}${needZero ? "零" : ""}${head}`;
      needZero = grp < 1000;
    } else if (head.length > 0) {
      needZero = true;
    }
    n = Math.floor(n / 10000);
    bigIdx += 1;
  }
  return `${head}元`;
}

export function toChineseCapital(cents: number): string {
  if (cents <= 0) return "零元整";
  const yuan = Math.floor(cents / 100);
  const jiao = Math.floor((cents % 100) / 10);
  const fen = cents % 10;
  const head = formatYuanPart(yuan);
  if (jiao === 0 && fen === 0) return `${head}整`;
  const tailJiao = jiao > 0 ? `${CN_DIGITS[jiao]}角` : yuan > 0 ? "零" : "";
  const tailFen = fen > 0 ? `${CN_DIGITS[fen]}分` : "";
  return `${head}${tailJiao}${tailFen}`;
}

export function todayIso(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function extractRouteDest(desc: string): string {
  const idx = desc.indexOf("→");
  if (idx === -1) return "";
  const left = desc.slice(0, idx).trim();
  const parts = left.split(/\s+/);
  return parts[parts.length - 1] ?? "";
}
