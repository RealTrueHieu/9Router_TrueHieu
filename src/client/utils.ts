export const numberFormatter = new Intl.NumberFormat("vi-VN");
export const compactFormatter = new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 });
export const percentFormatter = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

export function formatNumber(value: number | null | undefined): string {
  return numberFormatter.format(Number.isFinite(value) ? Number(value) : 0);
}

export function formatCompact(value: number | null | undefined): string {
  return compactFormatter.format(Number.isFinite(value) ? Number(value) : 0);
}

export function formatPercent(value: number | null | undefined): string {
  const safe = Number.isFinite(value) ? Number(value) : 0;
  const normalized = safe <= 1 && safe > 0 ? safe * 100 : safe;
  return `${percentFormatter.format(normalized)}%`;
}

export function formatDate(value: string | null | undefined, withTime = true): string {
  if (!value) return "Chưa có";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", second: "2-digit" } : {}),
  }).format(date);
}

export function relativeTime(value: string | null | undefined): string {
  if (!value) return "Chưa có";
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return value;
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  const formatter = new Intl.RelativeTimeFormat("vi", { numeric: "auto" });
  if (abs < 60) return formatter.format(seconds, "second");
  if (abs < 3600) return formatter.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return formatter.format(Math.round(seconds / 3600), "hour");
  return formatter.format(Math.round(seconds / 86400), "day");
}

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function statusTone(status: number): "success" | "warning" | "danger" | "neutral" {
  if (status >= 200 && status < 300) return "success";
  if (status >= 400 && status < 500) return "warning";
  if (status >= 500) return "danger";
  return "neutral";
}

export function providerTone(status: string | null | undefined): "success" | "warning" | "danger" | "neutral" {
  const normalized = status?.toLowerCase() ?? "";
  if (["ok", "healthy", "success", "passed", "online"].includes(normalized)) return "success";
  if (["warning", "cooldown", "degraded", "pending"].includes(normalized)) return "warning";
  if (["error", "failed", "offline", "unhealthy"].includes(normalized)) return "danger";
  return "neutral";
}

export function providerStatusLabel(status: string | null | undefined): string {
  const normalized = status?.toLowerCase() ?? "";
  if (["ok", "healthy", "success", "passed", "online"].includes(normalized)) return "Ổn định";
  if (["warning", "degraded"].includes(normalized)) return "Suy giảm";
  if (["cooldown"].includes(normalized)) return "Tạm nghỉ";
  if (["error", "failed", "offline", "unhealthy"].includes(normalized)) return "Lỗi";
  if (["testing", "pending"].includes(normalized)) return "Đang kiểm tra";
  return "Chưa kiểm tra";
}

