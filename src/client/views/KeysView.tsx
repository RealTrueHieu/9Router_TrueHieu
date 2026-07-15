import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { api, errorMessage } from "../api";
import type { CreatedRouterKey, RouterKey } from "../types";
import { Button, CopyButton, EmptyState, ErrorState, Field, IconButton, LoadingState, Modal, PageHeader, StatusBadge } from "../ui";
import { formatDate, relativeTime } from "../utils";

type Notify = (tone: "success" | "error" | "info", message: string) => void;

export function KeysView({ notify }: { notify: Notify }) {
  const [keys, setKeys] = useState<RouterKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<CreatedRouterKey | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RouterKey | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const data = await api.keys(); setKeys(Array.isArray(data) ? data : []); }
    catch (requestError) { setError(errorMessage(requestError)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) { setNameError("Nhập tên để nhận diện khóa."); return; }
    setSaving(true);
    try {
      const result = await api.createKey(name.trim());
      setCreated(result);
      setCreatorOpen(false);
      setName("");
      notify("success", "Đã tạo API key.");
      await load();
    } catch (requestError) { notify("error", errorMessage(requestError)); }
    finally { setSaving(false); }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try { await api.deleteKey(deleteTarget.id); setDeleteTarget(null); notify("success", "Đã thu hồi API key."); await load(); }
    catch (requestError) { notify("error", errorMessage(requestError)); }
    finally { setDeleting(false); }
  };

  const openCreator = () => { setName(""); setNameError(""); setCreatorOpen(true); };

  return (
    <>
      <PageHeader title="API keys" description="Cấp và thu hồi khóa dùng để gọi endpoint của router." actions={<><Button icon={RefreshCw} onClick={() => void load()} disabled={loading}>Làm mới</Button><Button variant="primary" icon={Plus} onClick={openCreator}>Tạo API key</Button></>} />
      <div className="security-note"><ShieldCheck size={19} aria-hidden="true" /><div><strong>Khóa chỉ hiện một lần khi tạo</strong><span>Không gửi khóa qua chat hoặc lưu trực tiếp trong mã nguồn.</span></div></div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={() => void load()} /> : !keys.length ? <EmptyState title="Chưa có API key" detail="Tạo khóa đầu tiên để kết nối client với router." action={<Button variant="primary" icon={Plus} onClick={openCreator}>Tạo API key</Button>} /> : (
        <section className="panel panel--flush">
          <div className="table-wrap">
            <table className="responsive-table keys-table">
              <thead><tr><th>Tên khóa</th><th>Tiền tố</th><th>Trạng thái</th><th>Tạo lúc</th><th>Dùng gần nhất</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>{keys.map((key) => <tr key={key.id}>
                <td data-label="Tên khóa"><div className="primary-cell"><span className="key-mark"><KeyRound size={16} /></span><strong>{key.name}</strong></div></td>
                <td data-label="Tiền tố"><div className="inline-code"><code>{key.prefix}{key.prefix.endsWith("…") || key.prefix.endsWith("...") ? "" : "…"}</code><CopyButton value={key.prefix} label="Sao chép tiền tố" /></div></td>
                <td data-label="Trạng thái"><StatusBadge tone={key.active ? "success" : "neutral"}>{key.active ? "Hoạt động" : "Đã thu hồi"}</StatusBadge></td>
                <td data-label="Tạo lúc">{formatDate(key.createdAt)}</td>
                <td data-label="Dùng gần nhất" title={key.lastUsedAt ? formatDate(key.lastUsedAt) : undefined}>{key.lastUsedAt ? relativeTime(key.lastUsedAt) : "Chưa dùng"}</td>
                <td className="row-actions"><IconButton label={`Thu hồi ${key.name}`} icon={Trash2} variant="danger" disabled={!key.active} onClick={() => setDeleteTarget(key)} /></td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      <Modal open={creatorOpen} size="small" title="Tạo API key" description="Đặt tên theo thiết bị hoặc ứng dụng sẽ sử dụng khóa." onClose={() => !saving && setCreatorOpen(false)} footer={<><Button onClick={() => setCreatorOpen(false)} disabled={saving}>Hủy</Button><Button form="key-form" type="submit" variant="primary" icon={KeyRound} disabled={saving}>{saving ? "Đang tạo" : "Tạo khóa"}</Button></>}>
        <form id="key-form" onSubmit={create}><Field label="Tên khóa" error={nameError} hint="Ví dụ: MacBook Codex, máy chủ production"><input autoFocus value={name} maxLength={80} placeholder="Thiết bị cá nhân" onChange={(event) => { setName(event.target.value); setNameError(""); }} /></Field></form>
      </Modal>

      <Modal open={Boolean(created)} size="medium" title="Lưu API key ngay" description="Đây là lần duy nhất router hiển thị toàn bộ khóa." onClose={() => setCreated(null)} footer={<Button variant="primary" icon={CheckCircle2} onClick={() => setCreated(null)}>Tôi đã lưu khóa</Button>}>
        <div className="secret-display"><code>{created?.key || "Không nhận được giá trị khóa từ máy chủ"}</code>{created?.key ? <CopyButton value={created.key} label="Sao chép API key" /> : null}</div>
        <p className="modal-warning">Nếu làm mất khóa, hãy thu hồi khóa này và tạo khóa mới.</p>
      </Modal>

      <Modal open={Boolean(deleteTarget)} size="small" title="Thu hồi API key?" description="Các ứng dụng đang dùng khóa sẽ bị từ chối ngay." onClose={() => !deleting && setDeleteTarget(null)} footer={<><Button onClick={() => setDeleteTarget(null)} disabled={deleting}>Hủy</Button><Button variant="danger" icon={Trash2} onClick={() => void remove()} disabled={deleting}>{deleting ? "Đang thu hồi" : "Thu hồi khóa"}</Button></>}><p>Thu hồi khóa <strong>{deleteTarget?.name}</strong>. Thao tác này không thể hoàn tác.</p></Modal>
    </>
  );
}

