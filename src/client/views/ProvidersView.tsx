import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  CloudDownload,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Trash2,
} from "lucide-react";
import { api, errorMessage } from "../api";
import { ProviderLogo } from "../ProviderLogo";
import { ProviderApiKeys } from "./ProviderApiKeys";
import type { ModelTestResult, Provider, ProviderInput, ProviderPreset } from "../types";
import {
  Button,
  ErrorState,
  Field,
  HelpTooltip,
  IconButton,
  LoadingState,
  Modal,
  PageHeader,
  StatusBadge,
  Toggle,
} from "../ui";
import { formatDate, providerStatusLabel, providerTone, slugify } from "../utils";
import "./providers-workbench.css";

type Notify = (tone: "success" | "error" | "info", message: string) => void;

type ModelRow = {
  id: string;
  value: string;
  baseUrl?: string;
};

type LoadOptions = {
  initial?: boolean;
  preferredId?: string;
  quiet?: boolean;
};

const NEW_PROVIDER_ID = "__new_provider__";
const DEFAULT_MODEL_TEST_PROMPT = "Reply with exactly: OK";
let nextModelRowId = 0;

const EMPTY_FORM: ProviderInput = {
  name: "",
  slug: "",
  preset: "",
  baseUrl: "",
  authStyle: "bearer",
  enabled: true,
  apiKey: "",
};

function modelRows(models: (string | { value: string; baseUrl?: string })[] = [], presetId?: string): ModelRow[] {
  return models.map((item) => {
    if (typeof item === "string") {
      return { id: `model-${nextModelRowId++}`, value: item, baseUrl: undefined };
    }
    return { id: `model-${nextModelRowId++}`, value: item.value, baseUrl: item.baseUrl };
  });
}

function formFromProvider(provider: Provider): ProviderInput {
  return {
    name: provider.name,
    slug: provider.slug,
    preset: provider.preset ?? "custom",
    baseUrl: provider.baseUrl,
    authStyle: provider.authStyle,
    enabled: provider.enabled,
    apiKey: "",
  };
}

function formFromPreset(preset: ProviderPreset): ProviderInput {
  return {
    name: preset.id === "custom" ? "" : preset.name,
    slug: preset.id === "custom" ? "" : slugify(preset.name),
    preset: preset.id,
    baseUrl: preset.baseUrl,
    authStyle: preset.authStyle,
    enabled: true,
    apiKey: "",
  };
}

function normalizedModels(rows: ModelRow[]): string[] {
  return [...new Set(rows.map((row) => row.value.trim()).filter(Boolean))].slice(0, 80);
}

function normalizedModelRows(rows: ModelRow[]): { value: string; baseUrl?: string }[] {
  return rows
    .filter((row) => row.value.trim())
    .map((row) => ({ value: row.value.trim(), baseUrl: row.baseUrl?.trim() || undefined }));
}

function draftFingerprint(form: ProviderInput, rows: ModelRow[]): string {
  return JSON.stringify({
    name: form.name,
    slug: form.slug,
    preset: form.preset,
    baseUrl: form.baseUrl,
    authStyle: form.authStyle,
    enabled: form.enabled,
    apiKey: form.apiKey ?? "",
    models: rows.map((row) => ({ value: row.value, baseUrl: row.baseUrl })),
  });
}

function activeProviderStatus(provider: Provider): string | null {
  if (provider.cooldownUntil && Date.parse(provider.cooldownUntil) > Date.now()) return "cooldown";
  return provider.lastTestStatus;
}

function authLabel(style: ProviderInput["authStyle"]): string {
  if (style === "x-api-key") return "x-api-key header";
  if (style === "query") return "Query parameter (?key=)";
  return "Authorization: Bearer";
}

export function ProvidersView({ notify }: { notify: Notify }) {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [presets, setPresets] = useState<ProviderPreset[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<ProviderInput>(EMPTY_FORM);
  const [models, setModels] = useState<ModelRow[]>([]);
  const [baseline, setBaseline] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Provider | null>(null);
  const [modelTestTarget, setModelTestTarget] = useState<{ provider: Provider; model: string } | null>(null);
  const [modelTestPrompt, setModelTestPrompt] = useState(DEFAULT_MODEL_TEST_PROMPT);
  const [modelTestRunning, setModelTestRunning] = useState(false);
  const [modelTestResult, setModelTestResult] = useState<ModelTestResult | null>(null);
  const [modelTestError, setModelTestError] = useState("");

  const load = useCallback(async ({ initial = false, preferredId, quiet = false }: LoadOptions = {}) => {
    if (initial) setLoading(true);
    else setRefreshing(true);
    if (initial) setError("");
    try {
      const [providerData, presetData] = await Promise.all([api.providers(), api.presets()]);
      const providerList = Array.isArray(providerData) ? providerData : [];
      const presetList = Array.isArray(presetData) ? presetData : [];
      if (!presetList.length) throw new Error("Không tải được danh sách mẫu provider.");
      setProviders(providerList);
      setPresets(presetList);
      setSelectedId((current) => {
        if (preferredId && providerList.some((provider) => provider.id === preferredId)) return preferredId;
        if (current === NEW_PROVIDER_ID) return current;
        if (current && providerList.some((provider) => provider.id === current)) return current;
        return providerList[0]?.id ?? NEW_PROVIDER_ID;
      });
    } catch (requestError) {
      const message = errorMessage(requestError);
      if (initial) setError(message);
      else if (!quiet) notify("error", message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [notify]);

  useEffect(() => {
    void load({ initial: true });
  }, [load]);

  const sortedProviders = useMemo(
    () => [...providers].sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name, "vi")),
    [providers],
  );
  const selectedProvider = useMemo(
    () => providers.find((provider) => provider.id === selectedId) ?? null,
    [providers, selectedId],
  );
  const selectedPreset = useMemo(
    () => presets.find((preset) => preset.id === form.preset) ?? presets.find((preset) => preset.id === "custom") ?? null,
    [form.preset, presets],
  );
  const isNew = selectedId === NEW_PROVIDER_ID;
  const dirty = isNew || draftFingerprint(form, models) !== baseline;
  const busy = saving || testingId !== null || syncingId !== null || deletingId !== null;
  const addDisabled = saving;

  useEffect(() => {
    if (!selectedProvider) return;
    const nextForm = formFromProvider(selectedProvider);
    const nextModels = modelRows(selectedProvider.models ?? [], selectedProvider.preset ?? undefined);
    setForm(nextForm);
    setModels(nextModels);
    setBaseline(draftFingerprint(nextForm, nextModels));
    setSlugTouched(true);
    setShowApiKey(false);
    setErrors({});
  }, [selectedProvider]);

  useEffect(() => {
    if (selectedId !== NEW_PROVIDER_ID || !presets.length || form.preset) return;
    const preset = presets[0];
    const nextForm = formFromPreset(preset);
    setForm(nextForm);
    setModels(modelRows(preset.suggestedModels, preset.id));
    setBaseline("");
    setSlugTouched(false);
  }, [form.preset, presets, selectedId]);

  const chooseProvider = (provider: Provider) => {
    if (busy) return;
    setSelectedId(provider.id);
  };

  const startNew = (preset = presets[0]) => {
    if (!preset || saving) return;
    const nextForm = formFromPreset(preset);
    setSelectedId(NEW_PROVIDER_ID);
    setForm(nextForm);
    setModels(modelRows(preset.suggestedModels, preset.id));
    setBaseline("");
    setSlugTouched(false);
    setShowApiKey(false);
    setErrors({});
  };

  const update = <K extends keyof ProviderInput>(key: K, value: ProviderInput[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: "" }));
  };

  const applyPreset = (presetId: string) => {
    const preset = presets.find((item) => item.id === presetId);
    if (!preset) return;
    setForm((current) => ({
      ...current,
      preset: preset.id,
      baseUrl: preset.baseUrl,
      authStyle: preset.authStyle,
      ...(isNew ? {
        name: preset.id === "custom" ? "" : preset.name,
        slug: preset.id === "custom" ? "" : slugify(preset.name),
      } : {}),
    }));
    setModels(modelRows(preset.suggestedModels, preset.id));
    setSlugTouched(!isNew);
    setErrors({});
  };

  const resetDraft = () => {
    if (selectedProvider) {
      const nextForm = formFromProvider(selectedProvider);
      const nextModels = modelRows(selectedProvider.models ?? [], selectedProvider.preset ?? undefined);
      setForm(nextForm);
      setModels(nextModels);
      setBaseline(draftFingerprint(nextForm, nextModels));
      setSlugTouched(true);
    } else if (presets[0]) {
      startNew(presets[0]);
    }
    setShowApiKey(false);
    setErrors({});
  };

  const cancelNew = () => {
    if (sortedProviders[0]) chooseProvider(sortedProviders[0]);
    else resetDraft();
  };

  const validate = (): ProviderInput | null => {
    const nextErrors: Record<string, string> = {};
    const name = form.name.trim();
    const slug = form.slug.trim();
    const baseUrl = form.baseUrl.trim().replace(/\/$/, "");
    if (!name) nextErrors.name = "Nhập tên hiển thị của provider.";
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) nextErrors.slug = "Chỉ dùng chữ thường, số và dấu gạch ngang.";
    try {
      const parsed = new URL(baseUrl);
      if (parsed.protocol !== "https:") nextErrors.baseUrl = "Endpoint phải sử dụng HTTPS.";
    } catch {
      nextErrors.baseUrl = "Nhập URL đầy đủ và hợp lệ.";
    }
    if (normalizedModelRows(models).length > 80) nextErrors.models = "Một provider hỗ trợ tối đa 80 model.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return null;
    return {
      ...form,
      name,
      slug,
      baseUrl,
      apiKey: form.apiKey?.trim() || undefined,
    };
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const validated = validate();
    if (!validated) return;
    const nextModels = normalizedModelRows(models);
    setSaving(true);
    try {
      if (isNew) {
        const created = await api.createProvider({ ...validated, models: nextModels });
        notify("success", `Đã thêm ${created.name}.`);
        await load({ preferredId: created.id, quiet: true });
      } else if (selectedProvider) {
        await api.updateProvider(selectedProvider.id, { ...validated, models: nextModels });
        notify("success", `Đã lưu cấu hình ${validated.name}.`);
        await load({ preferredId: selectedProvider.id, quiet: true });
      }
    } catch (requestError) {
      notify("error", errorMessage(requestError));
    } finally {
      setSaving(false);
    }
  };

  const testProvider = async (provider: Provider) => {
    setTestingId(provider.id);
    try {
      const result = await api.testProvider(provider.id);
      notify(result.ok ? "success" : "error", result.message || `Đã kiểm tra ${provider.name}.`);
      await load({ preferredId: provider.id, quiet: true });
    } catch (requestError) {
      notify("error", errorMessage(requestError));
      await load({ preferredId: provider.id, quiet: true });
    } finally {
      setTestingId(null);
    }
  };

  const syncModels = async (provider: Provider) => {
    setSyncingId(provider.id);
    try {
      const result = await api.testProvider(provider.id);
      if (!result.ok) {
        notify("error", result.message || "Không thể đồng bộ model từ provider.");
      } else {
        const discoveredCount = result.discoveredCount ?? result.models?.length ?? 0;
        notify("success", `Đã đồng bộ ${discoveredCount} model từ ${provider.name}.`);
      }
      await load({ preferredId: provider.id, quiet: true });
    } catch (requestError) {
      notify("error", errorMessage(requestError));
      await load({ preferredId: provider.id, quiet: true });
    } finally {
      setSyncingId(null);
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setDeletingId(deleteTarget.id);
    try {
      await api.deleteProvider(deleteTarget.id);
      notify("success", `Đã xóa ${deleteTarget.name}.`);
      setDeleteTarget(null);
      setSelectedId(null);
      await load({ quiet: true });
    } catch (requestError) {
      notify("error", errorMessage(requestError));
    } finally {
      setDeletingId(null);
    }
  };

  const openModelTest = (provider: Provider, model: string) => {
    setModelTestTarget({ provider, model: model.trim() });
    setModelTestPrompt(DEFAULT_MODEL_TEST_PROMPT);
    setModelTestResult(null);
    setModelTestError("");
  };

  const closeModelTest = () => {
    if (modelTestRunning) return;
    setModelTestTarget(null);
    setModelTestResult(null);
    setModelTestError("");
  };

  const runModelTest = async () => {
    if (!modelTestTarget) return;
    const prompt = modelTestPrompt.trim();
    if (!prompt) {
      setModelTestError("Nhập prompt để kiểm tra model.");
      return;
    }
    setModelTestRunning(true);
    setModelTestResult(null);
    setModelTestError("");
    try {
      const result = await api.testProviderModel(modelTestTarget.provider.id, modelTestTarget.model, prompt);
      setModelTestResult(result);
      notify(result.ok ? "success" : "error", result.message || (result.ok ? "Model đã phản hồi." : "Model không phản hồi thành công."));
    } catch (requestError) {
      const message = errorMessage(requestError);
      setModelTestError(message);
      notify("error", message);
    } finally {
      setModelTestRunning(false);
    }
  };

  const addModel = () => {
    if (models.length >= 80) return;
    setModels((current) => [...current, ...modelRows([""])]);
    setErrors((current) => ({ ...current, models: "" }));
  };

  const updateModel = (id: string, value: string, baseUrl?: string) => {
    setModels((current) => current.map((model) => model.id === id ? { ...model, value, baseUrl } : model));
    setErrors((current) => ({ ...current, models: "" }));
  };

  const removeModel = (id: string) => {
    setModels((current) => current.filter((model) => model.id !== id));
  };

  if (loading) return <LoadingState label="Đang tải provider" />;
  if (error) return <ErrorState message={error} onRetry={() => void load({ initial: true })} />;

  const status = selectedProvider ? activeProviderStatus(selectedProvider) : null;
  const logo = selectedPreset?.logo ?? selectedProvider?.logo;
  const brandColor = selectedPreset?.brandColor ?? selectedProvider?.brandColor ?? "#6b7679";
  const apiFormat = selectedPreset?.apiFormat ?? selectedProvider?.apiFormat ?? "Tùy chỉnh";
  const title = isNew ? (form.name || "Provider mới") : (selectedProvider?.name ?? "Provider");

  return (
    <>
      <PageHeader
        title="Providers"
        description="Kết nối, kiểm tra và quản lý catalog model của từng dịch vụ AI."
        actions={(
          <>
            <Button icon={RefreshCw} className={refreshing ? "is-spinning" : ""} onClick={() => void load()} disabled={refreshing || busy}>
              {refreshing ? "Đang tải" : "Làm mới"}
            </Button>
            <Button variant="primary" icon={Plus} onClick={() => startNew()} disabled={addDisabled}>Thêm provider</Button>
          </>
        )}
      />

      <section className="provider-workbench" aria-label="Cấu hình provider">
        <aside className="provider-rail">
          <div className="provider-rail__header">
            <div>
              <strong>Providers</strong>
              <span>{providers.length}</span>
            </div>
            <IconButton label="Thêm provider" icon={Plus} onClick={() => startNew()} disabled={addDisabled} />
          </div>

          <nav className="provider-rail__list" aria-label="Danh sách provider">
            {sortedProviders.map((provider) => {
              const providerStatus = activeProviderStatus(provider);
              const tone = providerTone(providerStatus);
              return (
                <button
                  key={provider.id}
                  type="button"
                  className={`provider-rail__item ${selectedId === provider.id ? "is-active" : ""}`}
                  onClick={() => chooseProvider(provider)}
                  disabled={busy}
                  aria-current={selectedId === provider.id ? "page" : undefined}
                >
                  <ProviderLogo logo={provider.logo} name={provider.name} brandColor={provider.brandColor} size="small" />
                  <span className="provider-rail__copy">
                    <strong>{provider.name}</strong>
                    <small>{provider.models.length} model · {provider.apiFormat}</small>
                  </span>
                  <span
                    className={`provider-rail__status provider-rail__status--${tone} ${provider.enabled ? "" : "is-disabled"}`}
                    title={provider.enabled ? providerStatusLabel(providerStatus) : "Đã tắt"}
                    aria-label={provider.enabled ? providerStatusLabel(providerStatus) : "Đã tắt"}
                  />
                </button>
              );
            })}
            {isNew ? (
              <button type="button" className="provider-rail__item is-active provider-rail__item--new" aria-current="page">
                <ProviderLogo logo={logo} name={title} brandColor={brandColor} size="small" />
                <span className="provider-rail__copy"><strong>{title}</strong><small>Chưa lưu</small></span>
                <span className="provider-rail__status provider-rail__status--neutral" />
              </button>
            ) : null}
          </nav>

          <div className="provider-rail__footer">
            <Button variant="ghost" icon={Plus} onClick={() => startNew()} disabled={addDisabled}>Thêm provider</Button>
          </div>
        </aside>

        <form id="provider-workbench-form" className="provider-detail" onSubmit={(event) => void save(event)}>
          <header className="provider-detail__header">
            <div className="provider-detail__identity">
              <ProviderLogo logo={logo} name={title} brandColor={brandColor} size="large" />
              <div>
                <div className="provider-detail__title-line">
                  <h2>{title}</h2>
                  {isNew ? <StatusBadge tone="neutral">Chưa lưu</StatusBadge> : <StatusBadge tone={providerTone(status)}>{providerStatusLabel(status)}</StatusBadge>}
                </div>
                <p>{selectedPreset?.description || "Endpoint tương thích API cho router."}</p>
              </div>
            </div>
            <div className="provider-detail__enabled">
              <span><strong>{form.enabled ? "Đang bật" : "Đã tắt"}</strong><small>Cho phép nhận yêu cầu</small></span>
              <Toggle checked={form.enabled} onChange={(checked) => update("enabled", checked)} label={`${form.enabled ? "Tắt" : "Bật"} provider`} disabled={busy} />
            </div>
          </header>

          <div className="provider-detail__body">
            <section className="provider-config-section">
              <div className="provider-config-section__heading">
                <div><Server aria-hidden="true" /><span><strong>Cấu hình kết nối</strong><small>Endpoint và giao thức upstream</small></span></div>
                {dirty && !isNew ? <span className="provider-unsaved">Thay đổi chưa lưu</span> : null}
              </div>

              <div className="provider-config-grid">
                <Field label="Mẫu provider" tooltip="Chọn mẫu provider có sẵn (OpenAI, Anthropic, Gemini...) để tự động điền cấu hình. Chọn 'custom' để tùy chỉnh hoàn toàn.">
                  <select value={form.preset} onChange={(event) => applyPreset(event.target.value)} disabled={busy}>
                    {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
                  </select>
                </Field>
                <Field label="API format" hint="Được xác định theo mẫu provider.">
                  <div className="provider-readonly-control"><Link2 aria-hidden="true" /><span>{apiFormat}</span></div>
                </Field>
                <Field label="Tên hiển thị" tooltip="Tên này sẽ hiển thị trong dashboard và logs. Không ảnh hưởng đến kỹ thuật." error={errors.name}>
                  <input
                    value={form.name}
                    autoFocus={isNew}
                    placeholder="Ví dụ: OpenAI chính"
                    disabled={busy}
                    onChange={(event) => {
                      const name = event.target.value;
                      setForm((current) => ({ ...current, name, ...(!slugTouched ? { slug: slugify(name) } : {}) }));
                      setErrors((current) => ({ ...current, name: "", slug: "" }));
                    }}
                  />
                </Field>
                <Field label="Slug" error={errors.slug} hint="Định danh nội bộ, chỉ dùng chữ thường và dấu gạch ngang.">
                  <input
                    value={form.slug}
                    placeholder="openai-chinh"
                    disabled={busy}
                    onChange={(event) => {
                      setSlugTouched(true);
                      update("slug", slugify(event.target.value));
                    }}
                  />
                  <HelpTooltip text="Slug là định danh duy nhất của provider, dùng để tham chiếu trong route fallback. Ví dụ: openai, anthropic, gemini-pro." />
                </Field>
                <Field label="Base URL" tooltip="URL gốc của provider API. Phải là HTTPS và kết thúc bằng /v1 (nếu là OpenAI-compatible)." error={errors.baseUrl}>
                  <input type="url" value={form.baseUrl} placeholder="https://api.example.com/v1" disabled={busy} onChange={(event) => update("baseUrl", event.target.value)} />
                </Field>
                <Field label="Kiểu xác thực" tooltip="Header được dùng để gửi API key khi gọi upstream provider.">
                  <select value={form.authStyle} disabled={busy} onChange={(event) => update("authStyle", event.target.value as ProviderInput["authStyle"])}>
                    <option value="bearer">Authorization: Bearer</option>
                    <option value="x-api-key">x-api-key header</option>
                    <option value="query">Query parameter (?key=)</option>
                  </select>
                </Field>
                {form.preset !== "nvidia-nim" && (
                  <Field label="API Key" tooltip="Mã khóa để xác thực với provider. Để trống nếu đã cấu hình ở bảng API Keys bên dưới. Sau khi lưu, key sẽ được mã hóa AES-256-GCM." error={errors.apiKey} hint={isNew ? "Mã khóa ban đầu (có thể để trống và cấu hình ở bảng API Keys)" : "Để trống nếu không muốn thay đổi"}>
                    <div className="provider-secret-input">
                      <input
                        type={showApiKey ? "text" : "password"}
                        value={form.apiKey}
                        placeholder={isNew ? "sk-..." : "••••••••••••••••"}
                        disabled={busy}
                        onChange={(event) => update("apiKey", event.target.value)}
                      />
                      <IconButton
                        type="button"
                        label={showApiKey ? "Ẩn API key" : "Hiện API key"}
                        icon={showApiKey ? EyeOff : Eye}
                        onClick={() => setShowApiKey((show) => !show)}
                      />
                    </div>
                  </Field>
                )}
                {form.preset === "nvidia-nim" && (
                  <div className="provider-readonly-control" style={{ gridColumn: "1 / -1", height: "auto", padding: "12px", background: "var(--surface-muted)", border: "1px dashed var(--border-strong)", borderRadius: "6px" }}>
                    <KeyRound aria-hidden="true" style={{ color: "var(--accent)", marginTop: "2px" }} />
                    <span style={{ whiteSpace: "normal", fontSize: "12px", color: "var(--muted)", lineHeight: "1.4" }}>
                      NVIDIA NIM không yêu cầu khóa cấu hình nội bộ. Sau khi lưu provider này, bạn có thể thêm và quản lý nhiều API Key của NVIDIA ở bảng <strong>API Keys (Failover tự động)</strong> bên dưới.
                    </span>
                  </div>
                )}
              </div>
            </section>

            {!isNew && selectedProvider && (
              <ProviderApiKeys provider={selectedProvider} onKeysChange={() => {}} />
            )}

            <section className="provider-config-section">
              <div className="provider-config-section__heading">
                <div><Server aria-hidden="true" /><span><strong>Models</strong><small>{models.length}/80 model đã thêm</small></span></div>
                <div className="provider-model-heading__actions">
                  <Button type="button" icon={Plus} onClick={addModel} disabled={models.length >= 80 || saving}>Thêm model</Button>
                  <HelpTooltip text="Model là tên của AI model mà provider hỗ trợ. Ví dụ: gpt-4o, claude-sonnet-4-0, gemini-2.0-flash. Router sẽ dùng model này khi có yêu cầu khớp với provider." />
                </div>
              </div>
              {errors.models && <div className="provider-model-error">{errors.models}</div>}
              <div className="provider-model-list">
                {models.length === 0 && (
                  <div className="provider-model-empty">Chưa có model nào. Click "Thêm model" để bắt đầu.</div>
                )}
                {models.map((model, index) => (
                  <div key={model.id} className="provider-model-row">
                    <span className="provider-model-row__number">{index + 1}</span>
                    <input
                      type="text"
                      value={model.value}
                      placeholder="@cf/meta/llama-3.3-70b-instruct"
                      disabled={saving}
                      onChange={(event) => updateModel(model.id, event.target.value)}
                    />
                    {form.preset === "cloudflare-workers-ai" && (
                      <input
                        type="url"
                        value={model.baseUrl || ""}
                        placeholder="Tùy chỉnh Base URL cho model này (tuỳ chọn)"
                        disabled={saving}
                        onChange={(event) => updateModel(model.id, model.value, event.target.value)}
                      />
                    )}
                    <Button type="button" variant="ghost" icon={Trash2} onClick={() => removeModel(model.id)} disabled={saving} />
                  </div>
                ))}
              </div>
            </section>
          </div>

          <footer className="provider-detail__footer">
            <div>
              {!isNew && selectedProvider ? (
                <Button type="button" variant="danger" icon={Trash2} onClick={() => setDeleteTarget(selectedProvider)} disabled={busy}>Xóa provider</Button>
              ) : null}
            </div>
            <div>
              {isNew ? <Button type="button" onClick={cancelNew} disabled={busy}>Hủy</Button> : <Button type="button" icon={RotateCcw} onClick={resetDraft} disabled={busy || !dirty}>Hoàn tác</Button>}
              {!isNew && selectedProvider ? (
                <Button
                  type="button"
                  icon={FlaskConical}
                  className={testingId === selectedProvider.id ? "is-spinning" : ""}
                  disabled={busy || dirty}
                  title={dirty ? "Lưu thay đổi trước khi kiểm tra" : "Kiểm tra kết nối"}
                  onClick={() => void testProvider(selectedProvider)}
                >
                  {testingId === selectedProvider.id ? "Đang kiểm tra" : "Kiểm tra"}
                </Button>
              ) : null}
              <Button type="submit" variant="primary" icon={Save} disabled={busy || (!isNew && !dirty)}>{saving ? "Đang lưu" : "Lưu provider"}</Button>
            </div>
          </footer>
        </form>
      </section>

      <Modal
        open={Boolean(deleteTarget)}
        size="small"
        title="Xóa provider?"
        description="Provider sẽ ngừng nhận yêu cầu và bị gỡ khỏi danh sách."
        onClose={() => !deletingId && setDeleteTarget(null)}
        footer={(
          <>
            <Button onClick={() => setDeleteTarget(null)} disabled={Boolean(deletingId)}>Hủy</Button>
            <Button variant="danger" icon={Trash2} onClick={() => void remove()} disabled={Boolean(deletingId)}>
              {deletingId ? "Đang xóa" : "Xóa provider"}
            </Button>
          </>
        )}
      >
        <p>Provider <strong>{deleteTarget?.name}</strong> có thể đang nằm trong tuyến fallback. Nếu đang được sử dụng, router sẽ yêu cầu gỡ provider khỏi tuyến trước.</p>
      </Modal>

      <Modal
        open={Boolean(modelTestTarget)}
        size="medium"
        title="Test model"
        description={modelTestTarget ? `${modelTestTarget.provider.name} · ${modelTestTarget.model}` : undefined}
        onClose={closeModelTest}
        footer={(
          <>
            <Button onClick={closeModelTest} disabled={modelTestRunning}>Đóng</Button>
            <Button variant="primary" icon={FlaskConical} onClick={() => void runModelTest()} disabled={modelTestRunning || !modelTestPrompt.trim()}>
              {modelTestRunning ? "Đang gọi model" : modelTestResult ? "Test lại" : "Chạy test"}
            </Button>
          </>
        )}
      >
        <div className="model-test-dialog">
          <Field label="Prompt kiểm tra" error={modelTestError}>
            <textarea
              rows={3}
              value={modelTestPrompt}
              disabled={modelTestRunning}
              onChange={(event) => { setModelTestPrompt(event.target.value); setModelTestError(""); }}
            />
          </Field>
          {modelTestResult ? (
            <section className={`model-test-result ${modelTestResult.ok ? "is-success" : "is-error"}`} aria-live="polite">
              <header>
                <StatusBadge tone={modelTestResult.ok ? "success" : "danger"}>{modelTestResult.ok ? "Có phản hồi" : "Không thành công"}</StatusBadge>
                <span>{modelTestResult.latencyMs.toLocaleString("vi-VN")} ms</span>
              </header>
              <dl>
                <div><dt>Protocol</dt><dd>{modelTestResult.protocol}</dd></div>
                <div><dt>HTTP</dt><dd>{modelTestResult.status ?? "-"}</dd></div>
                <div><dt>Model</dt><dd title={modelTestResult.model}>{modelTestResult.model}</dd></div>
              </dl>
              <div className="model-test-response">
                <strong>Response</strong>
                <pre>{modelTestResult.response || modelTestResult.message || "Không có nội dung trả về."}</pre>
              </div>
            </section>
          ) : (
            <div className="model-test-idle" aria-live="polite">
              <FlaskConical aria-hidden="true" />
              <span>{modelTestRunning ? "Đang chờ upstream phản hồi..." : "Sẵn sàng kiểm tra"}</span>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
