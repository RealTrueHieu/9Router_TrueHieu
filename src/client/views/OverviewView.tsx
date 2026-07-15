import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Boxes,
  CheckCircle2,
  Copy,
  KeyRound,
  Network,
  RefreshCw,
  Route,
  Timer,
  X,
  Zap,
} from "lucide-react";
import { api, errorMessage } from "../api";
import type { DashboardData, HourlyPoint, RequestLog } from "../types";
import { Button, CopyButton, EmptyState, ErrorState, HelpTooltip, LoadingState, PageHeader, StatusBadge } from "../ui";
import {
  formatCompact,
  formatNumber,
  formatPercent,
  providerStatusLabel,
  providerTone,
  relativeTime,
  statusTone,
} from "../utils";

const EMPTY_SUMMARY = {
  requests24h: 0,
  successRate: 0,
  tokens24h: 0,
  activeProviders: 0,
  activeRoutes: 0,
};

function pointRequests(point: HourlyPoint): number {
  return Number(point.requests ?? point.total ?? 0);
}

function pointLabel(point: HourlyPoint, index: number): string {
  const raw = point.hour ?? point.timestamp;
  if (!raw) return `${index}:00`;
  const date = new Date(raw);
  if (!Number.isNaN(date.getTime())) return new Intl.DateTimeFormat("vi-VN", { hour: "2-digit" }).format(date);
  return raw.length > 5 ? raw.slice(-5) : raw;
}

function MiniChart({ data }: { data: HourlyPoint[] }) {
  const max = Math.max(1, ...data.map(pointRequests));
  if (!data.length) {
    return <EmptyState title="Chưa có lưu lượng" detail="Biểu đồ sẽ xuất hiện sau yêu cầu đầu tiên." />;
  }
  return (
    <div className="bar-chart" role="img" aria-label="Số yêu cầu theo giờ trong 24 giờ qua">
      {data.map((point, index) => {
        const value = pointRequests(point);
        const height = value === 0 ? 2 : Math.max(6, (value / max) * 100);
        return (
          <div className="bar-chart__column" key={`${point.hour ?? point.timestamp ?? "hour"}-${index}`}>
            <div className="bar-chart__track" title={`${pointLabel(point, index)}: ${formatNumber(value)} yêu cầu`}>
              <span style={{ height: `${height}%` }} />
            </div>
            {(index === 0 || index === data.length - 1 || index % Math.max(1, Math.ceil(data.length / 6)) === 0) ? (
              <small>{pointLabel(point, index)}</small>
            ) : <small aria-hidden="true">&nbsp;</small>}
          </div>
        );
      })}
    </div>
  );
}

function RecentLogs({ logs }: { logs: RequestLog[] }) {
  if (!logs.length) return <EmptyState title="Chưa có yêu cầu" detail="Nhật ký gần nhất sẽ được hiển thị tại đây." />;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Thời gian</th><th>Tuyến</th><th>Provider</th><th>Trạng thái</th><th>Độ trễ</th></tr></thead>
        <tbody>
          {logs.slice(0, 6).map((log) => (
            <tr key={log.id}>
              <td title={log.createdAt}>{relativeTime(log.createdAt)}</td>
              <td><code>{log.routeSlug || "-"}</code></td>
              <td>{log.providerName || "-"}</td>
              <td><StatusBadge tone={statusTone(log.status)}>{log.status || "-"}</StatusBadge></td>
              <td>{formatNumber(log.latencyMs)} ms</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OverviewView({ onNavigate }: { onNavigate: (view: "providers" | "routes" | "keys") => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [snippet, setSnippet] = useState<"openai" | "codex" | "claude">("openai");
  const [showWelcome, setShowWelcome] = useState(() => {
    try { return !sessionStorage.getItem("9router-welcome-dismissed"); } catch { return true; }
  });

  const load = useCallback(async (background = false) => {
    background ? setRefreshing(true) : setLoading(true);
    setError("");
    try {
      setData(await api.dashboard());
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const dismissWelcome = () => {
    setShowWelcome(false);
    try { sessionStorage.setItem("9router-welcome-dismissed", "1"); } catch {}
  };

  const origin = window.location.origin;
  const baseUrl = `${origin}/v1`;
  const snippets = useMemo(() => ({
    openai: `OPENAI_BASE_URL=${baseUrl}\nOPENAI_API_KEY=<khóa-router>`,
    codex: `# Dùng khi client Codex đọc biến môi trường OpenAI\nOPENAI_BASE_URL=${baseUrl}\nOPENAI_API_KEY=<khóa-router>`,
    claude: `# Router này công bố API tương thích OpenAI\n# Dùng client hỗ trợ endpoint OpenAI với model là slug của tuyến\ncurl ${baseUrl}/chat/completions \\\n  -H \"Authorization: Bearer <khóa-router>\" \\\n  -H \"Content-Type: application/json\" \\\n  -d '{\"model\":\"<slug-tuyến>\",\"messages\":[{\"role\":\"user\",\"content\":\"Xin chào\"}]}'`,
  }), [baseUrl]);
  const selectedSnippet = snippet === "claude"
    ? `# Dùng cho client Claude cho phép custom Anthropic base URL\nANTHROPIC_BASE_URL=${origin}\nANTHROPIC_API_KEY=<khóa-router>\nANTHROPIC_MODEL=<slug-tuyến>`
    : snippets[snippet];

  if (loading) return <><PageHeader title="Tổng quan" description="Tình trạng hoạt động trong 24 giờ gần nhất." /><LoadingState /></>;
  if (error && !data) return <><PageHeader title="Tổng quan" description="Tình trạng hoạt động trong 24 giờ gần nhất." /><ErrorState message={error} onRetry={() => void load()} /></>;

  const summary = data?.summary ?? EMPTY_SUMMARY;
  const health = Array.isArray(data?.providerHealth) ? data.providerHealth : [];
  const logs = Array.isArray(data?.recentLogs) ? data.recentLogs : [];
  const hourly = Array.isArray(data?.hourly) ? data.hourly : [];

  return (
    <>
      <PageHeader
        title="Tổng quan"
        description="Tình trạng hoạt động trong 24 giờ gần nhất."
        actions={<Button icon={RefreshCw} onClick={() => void load(true)} disabled={refreshing}>{refreshing ? "Đang tải" : "Làm mới"}</Button>}
      />
      {error ? <div className="inline-alert" role="alert">{error}</div> : null}

      {/* Welcome Banner */}
      <div className={`welcome-banner ${showWelcome ? "" : "is-hidden"}`} role="status">
        <div className="welcome-banner__content">
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Chào mừng đến với 9Router! 👋</div>
          <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 10 }}>
            Chỉ 3 bước đơn giản để bắt đầu sử dụng AI API thông qua router.
          </div>
          <div className="welcome-banner__steps">
            <div className="welcome-banner__step">
              <span className="welcome-banner__step-icon">1</span>
              <span>Thêm provider (OpenAI, Anthropic…)</span>
            </div>
            <div className="welcome-banner__step">
              <span className="welcome-banner__step-icon">2</span>
              <span>Tạo tuyến fallback để định tuyến model</span>
            </div>
            <div className="welcome-banner__step">
              <span className="welcome-banner__step-icon">3</span>
              <span>Lấy router API key để kết nối client</span>
            </div>
          </div>
        </div>
        <div className="welcome-banner__dismiss">
          <Button variant="ghost" icon={X} onClick={dismissWelcome} label="Đóng thông báo chào mừng" />
        </div>
      </div>

      {/* Quick Start */}
      <section className="quick-start-section" aria-label="Bắt đầu nhanh">
        <div className="quick-start-section__title">
          Bắt đầu nhanh <HelpTooltip text="Hướng dẫn 3 bước để thiết lập router trong vài phút." />
        </div>
        <div className="quick-start-steps">
          <article className="quick-start-step">
            <div className="quick-start-step__number">1</div>
            <div className="quick-start-step__content">
              <h3>Thêm Provider</h3>
              <p>Chọn một provider có sẵn (OpenAI, Anthropic, Gemini…) hoặc thêm endpoint tùy chỉnh. Provider là nguồn AI mà router sẽ gửi yêu cầu đến.</p>
              <button className="quick-start-step__link" onClick={() => onNavigate("providers")}>
                Mở Providers <Copy size={13} />
              </button>
            </div>
          </article>
          <article className="quick-start-step">
            <div className="quick-start-step__number">2</div>
            <div className="quick-start-step__content">
              <h3>Tạo Tuyến Fallback</h3>
              <p>Định nghĩa một "tuyến" với tên model ngắn (ví dụ: <code style={{ fontSize: 12 }}>lap-trinh</code>) và xếp thứ tự các provider sẽ thử. Khi provider chính lỗi, router tự động chuyển sang provider dự phòng.</p>
              <button className="quick-start-step__link" onClick={() => onNavigate("routes")}>
                Mở Tuyến Fallback <Copy size={13} />
              </button>
            </div>
          </article>
          <article className="quick-start-step">
            <div className="quick-start-step__number">3</div>
            <div className="quick-start-step__content">
              <h3>Lấy Router API Key</h3>
              <p>Tạo một API key để client (Codex, Claude Desktop, curl…) sử dụng khi gọi router. Key này thay thế cho tất cả API key của các provider riêng lẻ.</p>
              <button className="quick-start-step__link" onClick={() => onNavigate("keys")}>
                Quản lý API Keys <Copy size={13} />
              </button>
            </div>
          </article>
        </div>
      </section>

      <section className="metric-grid" aria-label="Chỉ số chính">
        <article className="metric"><span className="metric__icon metric__icon--teal"><Activity size={18} /></span><div><small>Yêu cầu / 24 giờ</small><strong>{formatCompact(summary.requests24h)}</strong></div></article>
        <article className="metric"><span className="metric__icon metric__icon--green"><CheckCircle2 size={18} /></span><div><small>Tỷ lệ thành công</small><strong>{formatPercent(summary.successRate)}</strong></div></article>
        <article className="metric"><span className="metric__icon metric__icon--amber"><Zap size={18} /></span><div><small>Token / 24 giờ</small><strong>{formatCompact(summary.tokens24h)}</strong></div></article>
        <article className="metric"><span className="metric__icon metric__icon--blue"><Boxes size={18} /></span><div><small>Provider hoạt động</small><strong>{formatNumber(summary.activeProviders)}</strong></div></article>
        <article className="metric"><span className="metric__icon metric__icon--purple"><Route size={18} /></span><div><small>Tuyến hoạt động</small><strong>{formatNumber(summary.activeRoutes)}</strong></div></article>
      </section>

      <div className="overview-grid">
        <section className="panel panel--chart">
          <div className="panel__heading"><div><h2>Lưu lượng theo giờ</h2><p>Số yêu cầu được router tiếp nhận.</p></div><Activity size={18} /></div>
          <MiniChart data={hourly} />
        </section>
        <section className="panel">
          <div className="panel__heading"><div><h2>Sức khỏe provider</h2><p>Kết quả kiểm tra kết nối gần nhất.</p></div><Network size={18} /></div>
          {health.length ? <div className="health-list">{health.slice(0, 6).map((item, index) => {
            const status = item.status ?? item.lastTestStatus;
            return <div className="health-row" key={item.id ?? item.providerId ?? index}><span className={`health-dot health-dot--${providerTone(status)}`} /><div><strong>{item.name ?? item.providerName ?? "Provider"}</strong><small>{item.latencyMs != null ? `${formatNumber(item.latencyMs)} ms` : item.lastTestAt ? relativeTime(item.lastTestAt) : "Chưa có độ trễ"}</small></div><StatusBadge tone={providerTone(status)}>{providerStatusLabel(status)}</StatusBadge></div>;
          })}</div> : <EmptyState title="Chưa có provider" detail="Thêm provider để bắt đầu định tuyến." action={<Button icon={Boxes} onClick={() => onNavigate("providers")}>Thêm provider</Button>} />}
        </section>
      </div>

      <section className="panel">
        <div className="panel__heading"><div><h2>Yêu cầu gần đây</h2><p>Sáu lượt gọi mới nhất trên tất cả tuyến.</p></div><Timer size={18} /></div>
        <RecentLogs logs={logs} />
      </section>

      <section className="panel endpoint-panel">
        <div className="panel__heading"><div><h2>Kết nối router</h2><p>Dùng API key của router; model là slug của tuyến fallback.</p></div><KeyRound size={18} /></div>
        <div className="segmented" role="tablist" aria-label="Mẫu cấu hình">
          {(["openai", "codex", "claude"] as const).map((item) => <button key={item} role="tab" aria-selected={snippet === item} onClick={() => setSnippet(item)}>{item === "openai" ? "OpenAI SDK" : item === "codex" ? "Codex" : "Claude"}</button>)}
        </div>
        <div className="code-block">
          <pre>{selectedSnippet}</pre>
          <CopyButton value={selectedSnippet} label="Sao chép cấu hình" />
        </div>
        {snippet === "claude" ? <p className="protocol-note">Tuyến được chọn cần dùng provider hỗ trợ Messages API; router chuyển tiếp yêu cầu qua <code>/v1/messages</code>.</p> : null}
        <div className="quick-actions">
          <Button icon={KeyRound} onClick={() => onNavigate("keys")}>Quản lý API key</Button>
          <Button icon={Route} onClick={() => onNavigate("routes")}>Mở tuyến fallback</Button>
        </div>
      </section>
    </>
  );
}
