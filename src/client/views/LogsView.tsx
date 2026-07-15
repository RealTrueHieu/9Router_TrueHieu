import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Eye, RefreshCw, Search } from "lucide-react";
import { api, errorMessage } from "../api";
import type { RequestLog } from "../types";
import { Button, CopyButton, EmptyState, ErrorState, IconButton, LoadingState, Modal, PageHeader, StatusBadge, Toggle } from "../ui";
import { formatDate, formatNumber, relativeTime, statusTone } from "../utils";

export function LogsView() {
  const [logs, setLogs] = useState<RequestLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | "success" | "error">("all");
  const [route, setRoute] = useState("all");
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [selected, setSelected] = useState<RequestLog | null>(null);

  const load = useCallback(async (background = false) => {
    background ? setRefreshing(true) : setLoading(true);
    setError("");
    try { const data = await api.logs(100); setLogs(Array.isArray(data) ? data : []); }
    catch (requestError) { setError(errorMessage(requestError)); }
    finally { setLoading(false); setRefreshing(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => void load(true), 15_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, load]);

  const routes = useMemo(() => Array.from(new Set(logs.map((log) => log.routeSlug).filter(Boolean))).sort(), [logs]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return logs.filter((log) => {
      const code = Number(log.status);
      if (status === "success" && !(code >= 200 && code < 400)) return false;
      if (status === "error" && code < 400) return false;
      if (route !== "all" && log.routeSlug !== route) return false;
      if (query && ![log.requestId, log.routeSlug, log.providerName, log.model, log.errorCode].some((value) => String(value ?? "").toLowerCase().includes(query))) return false;
      return true;
    });
  }, [logs, route, search, status]);

  return (
    <>
      <PageHeader title="Nhật ký" description="100 yêu cầu gần nhất đi qua router." actions={<Button icon={RefreshCw} onClick={() => void load(true)} disabled={refreshing}>{refreshing ? "Đang tải" : "Làm mới"}</Button>} />
      <section className="log-toolbar" aria-label="Bộ lọc nhật ký">
        <label className="search-control"><Search size={16} aria-hidden="true" /><input value={search} placeholder="Request ID, model, provider…" aria-label="Tìm nhật ký" onChange={(event) => setSearch(event.target.value)} /></label>
        <select value={status} aria-label="Lọc theo trạng thái" onChange={(event) => setStatus(event.target.value as typeof status)}><option value="all">Mọi trạng thái</option><option value="success">Thành công</option><option value="error">Có lỗi</option></select>
        <select value={route} aria-label="Lọc theo tuyến" onChange={(event) => setRoute(event.target.value)}><option value="all">Mọi tuyến</option>{routes.map((slug) => <option key={slug} value={slug}>{slug}</option>)}</select>
        <label className="auto-refresh"><Toggle checked={autoRefresh} onChange={setAutoRefresh} label="Tự làm mới mỗi 15 giây" /><span>Tự làm mới</span></label>
        <span className="result-count">{formatNumber(filtered.length)} / {formatNumber(logs.length)}</span>
      </section>

      {loading ? <LoadingState /> : error && !logs.length ? <ErrorState message={error} onRetry={() => void load()} /> : (
        <>
          {error ? <div className="inline-alert" role="alert">{error}</div> : null}
          {!filtered.length ? <EmptyState title={logs.length ? "Không có kết quả phù hợp" : "Chưa có nhật ký"} detail={logs.length ? "Thử thay đổi từ khóa hoặc bộ lọc." : "Yêu cầu API đầu tiên sẽ xuất hiện tại đây."} /> : (
            <section className="panel panel--flush">
              <div className="table-wrap">
                <table className="responsive-table logs-table">
                  <thead><tr><th>Thời gian</th><th>Request ID</th><th>Tuyến / model</th><th>Provider</th><th>HTTP</th><th>Fallback</th><th>Độ trễ</th><th>Token</th><th><span className="sr-only">Chi tiết</span></th></tr></thead>
                  <tbody>{filtered.map((log) => <tr key={log.id}>
                    <td data-label="Thời gian" title={formatDate(log.createdAt)}>{relativeTime(log.createdAt)}</td>
                    <td data-label="Request ID"><div className="inline-code inline-code--request"><code title={log.requestId}>{log.requestId}</code><CopyButton value={log.requestId} label="Sao chép request ID" /></div></td>
                    <td data-label="Tuyến / model"><div className="stacked-cell"><code>{log.routeSlug || "-"}</code><small>{log.model || "-"}</small></div></td>
                    <td data-label="Provider">{log.providerName || "-"}</td>
                    <td data-label="HTTP"><StatusBadge tone={statusTone(Number(log.status))}>{log.status || "-"}</StatusBadge>{log.errorCode ? <small className="error-code">{log.errorCode}</small> : null}</td>
                    <td data-label="Fallback">#{Number(log.fallbackIndex ?? 0) + 1}</td>
                    <td data-label="Độ trễ">{formatNumber(log.latencyMs)} ms</td>
                    <td data-label="Token">{formatNumber(Number(log.promptTokens ?? 0) + Number(log.completionTokens ?? 0))}</td>
                    <td className="row-actions"><IconButton label="Xem chi tiết yêu cầu" icon={Eye} onClick={() => setSelected(log)} /></td>
                  </tr>)}</tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      <Modal open={Boolean(selected)} size="medium" title="Chi tiết yêu cầu" description={selected ? formatDate(selected.createdAt) : undefined} onClose={() => setSelected(null)} footer={<Button onClick={() => setSelected(null)}>Đóng</Button>}>
        {selected ? <dl className="detail-grid">
          <div className="detail-grid__wide"><dt>Request ID</dt><dd><code>{selected.requestId}</code><CopyButton value={selected.requestId} label="Sao chép request ID" /></dd></div>
          <div><dt>Trạng thái HTTP</dt><dd><StatusBadge tone={statusTone(Number(selected.status))}>{selected.status}</StatusBadge></dd></div>
          <div><dt>Độ trễ</dt><dd>{formatNumber(selected.latencyMs)} ms</dd></div>
          <div><dt>Tuyến</dt><dd><code>{selected.routeSlug}</code></dd></div>
          <div><dt>Model</dt><dd><code>{selected.model}</code></dd></div>
          <div><dt>Provider</dt><dd>{selected.providerName || "-"}</dd></div>
          <div><dt>Lượt fallback</dt><dd>#{Number(selected.fallbackIndex ?? 0) + 1}</dd></div>
          <div><dt>Prompt tokens</dt><dd>{formatNumber(selected.promptTokens)}</dd></div>
          <div><dt>Completion tokens</dt><dd>{formatNumber(selected.completionTokens)}</dd></div>
          <div className="detail-grid__wide"><dt>Mã lỗi</dt><dd>{selected.errorCode ? <code className="danger-text">{selected.errorCode}</code> : "Không có"}</dd></div>
        </dl> : null}
      </Modal>
    </>
  );
}

