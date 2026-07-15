import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Edit2,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { api, errorMessage } from "../api";
import type { Provider, ProviderApiKey } from "../types";
import {
  Button,
  Field,
  IconButton,
  LoadingState,
  StatusBadge,
} from "../ui";
import { formatDate } from "../utils";

interface ProviderApiKeysProps {
  provider: Provider;
  onKeysChange?: () => void;
}

export function ProviderApiKeys({ provider, onKeysChange }: ProviderApiKeysProps) {
  const [keys, setKeys] = useState<ProviderApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addingKey, setAddingKey] = useState(false);
  const [showNewKey, setShowNewKey] = useState(false);
  const [newKeyForm, setNewKeyForm] = useState({ apiKey: "", rpmLimit: 40, priority: 100, baseUrl: "" });
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [editKeyForm, setEditKeyForm] = useState({ rpmLimit: 40, priority: 100, enabled: true, baseUrl: "" });

  const loadKeys = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const loadedKeys = await api.providerApiKeys(provider.id);
      setKeys(loadedKeys);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [provider.id]);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  const handleCreateKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!newKeyForm.apiKey.trim()) return;
    setAddingKey(true);
    try {
      await api.createProviderApiKey(provider.id, newKeyForm.apiKey, newKeyForm.rpmLimit, newKeyForm.priority, newKeyForm.baseUrl.trim() || null);
      setShowNewKey(false);
      setNewKeyForm({ apiKey: "", rpmLimit: 40, priority: 100, baseUrl: "" });
      await loadKeys();
      onKeysChange?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAddingKey(false);
    }
  };

  const handleUpdateKey = async (keyId: string) => {
    try {
      await api.updateProviderApiKey(provider.id, keyId, {
        enabled: editKeyForm.enabled,
        rpmLimit: editKeyForm.rpmLimit,
        priority: editKeyForm.priority,
        baseUrl: editKeyForm.baseUrl.trim() || null,
      });
      setEditingKeyId(null);
      await loadKeys();
      onKeysChange?.();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleToggleEnabled = async (key: ProviderApiKey) => {
    try {
      await api.updateProviderApiKey(provider.id, key.id, { enabled: !key.enabled });
      await loadKeys();
      onKeysChange?.();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleDeleteKey = async (keyId: string) => {
    if (!window.confirm("Xóa API key này? Hành động không thể hoàn tác.")) return;
    try {
      await api.deleteProviderApiKey(provider.id, keyId);
      await loadKeys();
      onKeysChange?.();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleStartEdit = (key: ProviderApiKey) => {
    setEditKeyForm({
      rpmLimit: key.rpmLimit,
      priority: key.priority,
      enabled: key.enabled,
      baseUrl: key.baseUrl ?? "",
    });
    setEditingKeyId(key.id);
  };

  if (loading) return <LoadingState label="Đang tải API keys" />;

  return (
    <section className="provider-config-section provider-config-section--keys">
      <div className="provider-config-section__heading">
        <div>
          <KeyRound aria-hidden="true" />
          <span>
            <strong>API Keys (Failover tự động)</strong>
            <small>
              Thêm nhiều API key để tự động chuyển khi key bị lỗi/rate limit.
              Ưu tiên thấp hơn = ưu tiên dùng trước. RPM limit = giới hạn request/phút mỗi key.
            </small>
          </span>
        </div>
        <div className="provider-config-section__actions">
          {!showNewKey && (
            <Button type="button" icon={Plus} onClick={() => { setShowNewKey(true); setNewKeyForm({ apiKey: "", rpmLimit: 40, priority: 100, baseUrl: "" }); }}>
              Thêm API key
            </Button>
          )}
        </div>
      </div>

      {error && <p className="provider-keys-error" role="alert">{error}</p>}

      <div className="provider-keys-list">
        {showNewKey ? (
          <form onSubmit={handleCreateKey} className="provider-key-row provider-key-row--new">
            <div className="provider-key-cell">
              <Field label="API Key" hint="Key sẽ được mã hóa và lưu an toàn">
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newKeyForm.apiKey}
                  placeholder="Nhập API key"
                  disabled={addingKey}
                  onChange={(e) => setNewKeyForm((f) => ({ ...f, apiKey: e.target.value }))}
                  required
                />
              </Field>
            </div>
            <div className="provider-key-cell">
              <Field label="Base URL (tùy chọn)" hint="Dùng khi key có endpoint riêng (ví dụ: Cloudflare Gateway)">
                <input
                  type="url"
                  value={newKeyForm.baseUrl}
                  placeholder="https://gateway.ai.cloudflare.com/v1/..."
                  disabled={addingKey}
                  onChange={(e) => setNewKeyForm((f) => ({ ...f, baseUrl: e.target.value }))}
                />
              </Field>
            </div>
            <div className="provider-key-cell">
              <Field label="RPM Limit" hint="Số request tối đa mỗi phút cho key này">
                <input
                  type="number"
                  min="1"
                  max="10000"
                  value={newKeyForm.rpmLimit}
                  disabled={addingKey}
                  onChange={(e) => setNewKeyForm((f) => ({ ...f, rpmLimit: parseInt(e.target.value) || 1 }))}
                />
              </Field>
            </div>
            <div className="provider-key-cell">
              <Field label="Priority" hint="Số thấp hơn = ưu tiên dùng trước (1-999)">
                <input
                  type="number"
                  min="1"
                  max="999"
                  value={newKeyForm.priority}
                  disabled={addingKey}
                  onChange={(e) => setNewKeyForm((f) => ({ ...f, priority: parseInt(e.target.value) || 1 }))}
                />
              </Field>
            </div>
            <div className="provider-key-cell provider-key-cell--actions">
              <Button variant="primary" icon={Save} type="submit" disabled={addingKey || !newKeyForm.apiKey.trim()}>
                {addingKey ? "Đang thêm..." : "Thêm key"}
              </Button>
              <Button variant="ghost" icon={RotateCcw} onClick={() => setShowNewKey(false)} disabled={addingKey}>
                Hủy
              </Button>
            </div>
          </form>
        ) : keys.length === 0 ? (
          <div className="provider-keys-empty">
            <ShieldAlert aria-hidden="true" />
            <span>Chưa có API key nào. Thêm key đầu tiên để bật failover.</span>
            <Button type="button" icon={Plus} onClick={() => setShowNewKey(true)}>Thêm API key đầu tiên</Button>
          </div>
        ) : (
          <>
            <div className="provider-keys-header">
              <div className="provider-key-cell"><strong>API Key (ẩn)</strong></div>
              <div className="provider-key-cell"><strong>Base URL</strong></div>
              <div className="provider-key-cell"><strong>RPM Limit</strong></div>
              <div className="provider-key-cell"><strong>Priority</strong></div>
              <div className="provider-key-cell"><strong>Trạng thái</strong></div>
              <div className="provider-key-cell"><strong>Requests/Window</strong></div>
              <div className="provider-key-cell"><strong>Lỗi liên tiếp</strong></div>
              <div className="provider-key-cell"><strong>Cooldown</strong></div>
              <div className="provider-key-cell provider-key-cell--actions"><strong>Thao tác</strong></div>
            </div>
            {keys.map((key) => (
              <div className="provider-key-row" key={key.id}>
                <div className="provider-key-cell">
                  <span className="provider-key-preview">{key.id.slice(0, 8)}...</span>
                </div>
                <div className="provider-key-cell">
                  {editingKeyId === key.id ? (
                    <input
                      type="url"
                      value={editKeyForm.baseUrl}
                      placeholder="Không ghi đè (Mặc định)"
                      onChange={(e) => setEditKeyForm((f) => ({ ...f, baseUrl: e.target.value }))}
                      style={{ fontSize: "11px" }}
                    />
                  ) : (
                    <span className="provider-key-preview" title={key.baseUrl ?? "Mặc định (Dùng URL của provider)"}>
                      {key.baseUrl ? (key.baseUrl.length > 22 ? `${key.baseUrl.slice(0, 22)}...` : key.baseUrl) : "—"}
                    </span>
                  )}
                </div>
                <div className="provider-key-cell">
                  {editingKeyId === key.id ? (
                    <input
                      type="number"
                      min="1"
                      max="10000"
                      value={editKeyForm.rpmLimit}
                      onChange={(e) => setEditKeyForm((f) => ({ ...f, rpmLimit: parseInt(e.target.value) || 1 }))}
                      size={6}
                    />
                  ) : (
                    <span>{key.rpmLimit.toLocaleString("vi-VN")}</span>
                  )}
                </div>
                <div className="provider-key-cell">
                  {editingKeyId === key.id ? (
                    <input
                      type="number"
                      min="1"
                      max="999"
                      value={editKeyForm.priority}
                      onChange={(e) => setEditKeyForm((f) => ({ ...f, priority: parseInt(e.target.value) || 1 }))}
                      size={4}
                    />
                  ) : (
                    <span>{key.priority}</span>
                  )}
                </div>
                <div className="provider-key-cell">
                  <StatusBadge tone={key.enabled ? "success" : "neutral"}>{key.enabled ? "Đang bật" : "Đã tắt"}</StatusBadge>
                </div>
                <div className="provider-key-cell">
                  <span>{key.requestsCount}/{key.rpmLimit}</span>
                  <small className="provider-key-window">(reset: {formatDate(key.windowStart, true)})</small>
                </div>
                <div className="provider-key-cell">
                  <span className={key.consecutiveErrors > 0 ? "provider-key-errors" : ""}>{key.consecutiveErrors}</span>
                  {key.lastErrorCode && (
                    <span className="provider-key-last-error" title={key.lastErrorCode}>
                      <ShieldAlert aria-hidden="true" />
                      {key.lastErrorAt ? formatDate(key.lastErrorAt, true) : ""}
                    </span>
                  )}
                </div>
                <div className="provider-key-cell">
                  {key.cooldownUntil && new Date(key.cooldownUntil) > new Date() ? (
                    <span className="provider-key-cooldown">
                      <ShieldAlert aria-hidden="true" />
                      Cooldown đến {formatDate(key.cooldownUntil, true)}
                    </span>
                  ) : (
                    <span className="provider-key-healthy">—</span>
                  )}
                </div>
                <div className="provider-key-cell provider-key-cell--actions">
                  {editingKeyId === key.id ? (
                    <>
                      <IconButton
                        variant="secondary"
                        icon={Save}
                        label="Lưu thay đổi"
                        onClick={() => handleUpdateKey(key.id)}
                      />
                      <IconButton
                        variant="ghost"
                        icon={RotateCcw}
                        label="Hủy"
                        onClick={() => setEditingKeyId(null)}
                      />
                    </>
                  ) : (
                    <>
                      <IconButton
                        variant="secondary"
                        icon={Edit2}
                        label="Chỉnh sửa"
                        onClick={() => handleStartEdit(key)}
                        disabled={addingKey}
                      />
                      <IconButton
                        variant={key.enabled ? "secondary" : "ghost"}
                        icon={key.enabled ? ShieldAlert : CheckCircle2}
                        label={key.enabled ? "Tắt key" : "Bật key"}
                        onClick={() => handleToggleEnabled(key)}
                        disabled={addingKey}
                      />
                      <IconButton
                        variant="danger"
                        icon={Trash2}
                        label="Xóa key"
                        onClick={() => handleDeleteKey(key.id)}
                        disabled={addingKey}
                      />
                    </>
                  )}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}