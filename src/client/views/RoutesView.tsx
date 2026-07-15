import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps,
  type NodeTypes,
  type XYPosition,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./route-graph.css";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  GitBranch,
  Pencil,
  Plus,
  RefreshCw,
  Route,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { api, errorMessage } from "../api";
import { ProviderLogo } from "../ProviderLogo";
import type { Provider, RouteInput, RouteProtocol, RouteTarget, RouterRoute } from "../types";
import {
  Button,
  CopyButton,
  EmptyState,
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
import { slugify } from "../utils";

type Notify = (tone: "success" | "error" | "info", message: string) => void;
type EditableTarget = RouteTarget & { uid: string };

const PROTOCOLS: Array<{ value: RouteProtocol; label: string; endpoint: string }> = [
  { value: "chat", label: "Chat", endpoint: "/v1/chat/completions" },
  { value: "responses", label: "Responses", endpoint: "/v1/responses" },
  { value: "messages", label: "Messages", endpoint: "/v1/messages" },
  { value: "embeddings", label: "Embeddings", endpoint: "/v1/embeddings" },
];

function protocolMeta(protocol: RouteProtocol) {
  return PROTOCOLS.find((item) => item.value === protocol) ?? PROTOCOLS[0];
}

function supportsProtocol(provider: Provider, protocol: RouteProtocol) {
  return provider.protocols?.includes(protocol) ?? false;
}

function providersForProtocol(providers: Provider[], protocol: RouteProtocol) {
  return providers.filter((provider) => supportsProtocol(provider, protocol));
}

type RouteNodeData = {
  [key: string]: unknown;
  kind: "request" | "target" | "response";
  title: string;
  caption?: string;
  target?: EditableTarget;
  provider?: Provider;
  providers?: Provider[];
  index?: number;
  total?: number;
  editable?: boolean;
  showValidation?: boolean;
  onUpdate?: (uid: string, patch: Partial<EditableTarget>) => void;
  onMove?: (index: number, direction: -1 | 1) => void;
  onRemove?: (uid: string) => void;
};

type RouteFlowNode = Node<RouteNodeData, "routeNode">;

function preferredProvider(providers: Provider[]) {
  return providers.find((provider) => provider.enabled && provider.models?.length)
    ?? providers.find((provider) => provider.enabled)
    ?? providers.find((provider) => provider.models?.length)
    ?? providers[0];
}

function newTarget(position: number, providers: Provider[]): EditableTarget {
  const provider = preferredProvider(providers);
  return {
    uid: `${Date.now()}-${Math.random()}`,
    providerId: provider?.id ?? "",
    model: provider?.models?.[0] ?? "",
    position,
  };
}

function modelForProvider(currentModel: string, provider?: Provider) {
  if (!provider) return "";
  const model = currentModel.trim();
  return model && provider.models?.includes(model) ? model : provider.models?.[0] ?? "";
}

function RouteFlowNodeView({ data }: NodeProps<RouteFlowNode>) {
  if (data.kind !== "target") {
    const isRequest = data.kind === "request";
    return (
      <div className={`route-flow-endpoint route-flow-endpoint--${data.kind}`}>
        {!isRequest ? <Handle type="target" position={Position.Left} isConnectable={false} /> : null}
        <span className="route-flow-endpoint__icon" aria-hidden="true">
          {isRequest ? <Send size={18} /> : <CheckCircle2 size={18} />}
        </span>
        <div>
          <span>{isRequest ? "REQUEST" : "RESPONSE"}</span>
          <strong>{data.title}</strong>
          {data.caption ? <code>{data.caption}</code> : null}
        </div>
        {isRequest ? <Handle type="source" position={Position.Right} isConnectable={false} /> : null}
      </div>
    );
  }

  const target = data.target;
  if (!target) return null;
  const provider = data.provider;
  const providers = data.providers ?? [];
  const models = provider?.models ?? [];
  const index = data.index ?? 0;
  const invalidProvider = Boolean(data.showValidation && (!target.providerId || !provider));
  const invalidModel = Boolean(data.showValidation && !target.model.trim());
  const displayName = provider?.name ?? target.providerName ?? "Chưa chọn provider";
  const brandStyle = { "--route-node-brand": provider?.brandColor ?? "var(--muted-2)" } as CSSProperties;
  const modelListId = `route-models-${target.uid.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const chooseProvider = (providerId: string) => {
    const nextProvider = providers.find((item) => item.id === providerId);
    data.onUpdate?.(target.uid, {
      providerId,
      model: modelForProvider(target.model, nextProvider),
    });
  };

  return (
    <div
      className={`route-flow-node ${data.editable ? "route-flow-node--editable" : ""} ${invalidProvider || invalidModel ? "is-invalid" : ""}`}
      style={brandStyle}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="route-flow-node__header">
        <span className="route-flow-node__rank" aria-label={`Ưu tiên ${index + 1}`}>{index + 1}</span>
        <ProviderLogo logo={provider?.logo} name={displayName} brandColor={provider?.brandColor} />
        <div>
          <strong title={displayName}>{displayName}</strong>
          <span className={provider?.enabled ? "is-online" : ""}>
            {index === 0 ? "Đích chính" : `Fallback ${index}`}
            {provider ? ` · ${provider.enabled ? "Sẵn sàng" : "Đang tắt"}` : ""}
          </span>
        </div>
      </div>

      {data.editable ? (
        <div className="route-flow-node__fields">
          <label className={invalidProvider ? "has-error" : ""}>
            <span>Provider</span>
            <select
              className="nodrag nopan nowheel"
              value={target.providerId}
              aria-invalid={invalidProvider}
              onChange={(event) => chooseProvider(event.target.value)}
            >
              <option value="">Chọn provider</option>
              {providers.map((item) => (
                <option key={item.id} value={item.id}>{item.name}{item.enabled ? "" : " (đang tắt)"}</option>
              ))}
            </select>
          </label>
          <label className={invalidModel ? "has-error" : ""}>
            <span>Model</span>
            <input
              className="nodrag nopan nowheel"
              value={target.model}
              list={models.length ? modelListId : undefined}
              placeholder={models[0] ?? "Nhập model ID"}
              aria-invalid={invalidModel}
              onChange={(event) => data.onUpdate?.(target.uid, { model: event.target.value })}
            />
            {models.length ? <datalist id={modelListId}>{models.map((model) => <option key={model} value={model} />)}</datalist> : null}
          </label>
          {invalidProvider || invalidModel ? (
            <span className="route-flow-node__validation" role="alert">
              {invalidProvider ? "Chọn provider" : "Nhập model ID"}
            </span>
          ) : null}
        </div>
      ) : (
        <div className="route-flow-node__model">
          <span>MODEL</span>
          <code title={target.model}>{target.model || "Chưa cấu hình"}</code>
        </div>
      )}

      <div className="route-flow-node__footer">
        <span title={provider?.apiFormat}>{provider?.apiFormat ?? "Provider không khả dụng"}</span>
        {data.editable ? (
          <div className="route-flow-node__actions">
            <IconButton
              type="button"
              className="nodrag nopan"
              label="Đưa đích lên"
              icon={ArrowUp}
              disabled={index === 0}
              onClick={() => data.onMove?.(index, -1)}
            />
            <IconButton
              type="button"
              className="nodrag nopan"
              label="Đưa đích xuống"
              icon={ArrowDown}
              disabled={index === (data.total ?? 0) - 1}
              onClick={() => data.onMove?.(index, 1)}
            />
            <IconButton
              type="button"
              className="nodrag nopan"
              label="Bỏ đích"
              icon={X}
              variant="danger"
              onClick={() => data.onRemove?.(target.uid)}
            />
          </div>
        ) : null}
      </div>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

const routeNodeTypes = { routeNode: RouteFlowNodeView } as NodeTypes;

function RouteGraphCanvas({
  targets,
  providers,
  routeName,
  routeSlug,
  protocol,
  editable = false,
  showValidation = false,
  onUpdate,
  onMove,
  onRemove,
}: {
  targets: EditableTarget[];
  providers: Provider[];
  routeName: string;
  routeSlug: string;
  protocol: RouteProtocol;
  editable?: boolean;
  showValidation?: boolean;
  onUpdate?: (uid: string, patch: Partial<EditableTarget>) => void;
  onMove?: (index: number, direction: -1 | 1) => void;
  onRemove?: (uid: string) => void;
}) {
  const [positions, setPositions] = useState<Record<string, XYPosition>>({});
  const targetY = editable ? 38 : 92;
  const endpointY = editable ? 132 : 124;
  const firstTargetX = 272;
  const targetGap = 330;
  const endpoint = protocolMeta(protocol);

  const nodes = useMemo<RouteFlowNode[]>(() => {
    const responseX = targets.length ? firstTargetX + targets.length * targetGap : 370;
    return [
      {
        id: "route-request",
        type: "routeNode",
        position: { x: 34, y: endpointY },
        data: {
          kind: "request",
          title: endpoint.label,
          caption: endpoint.endpoint,
        },
        draggable: false,
        selectable: false,
        ariaLabel: `${routeName}: yêu cầu ${endpoint.label} tại ${endpoint.endpoint}`,
      },
      ...targets.map((target, index): RouteFlowNode => {
        const id = `route-target-${target.uid}`;
        const provider = providers.find((item) => item.id === target.providerId);
        return {
          id,
          type: "routeNode",
          position: positions[id] ?? { x: firstTargetX + index * targetGap, y: targetY },
          data: {
            kind: "target",
            title: provider?.name ?? target.providerName ?? "Provider",
            target,
            provider,
            providers,
            index,
            total: targets.length,
            editable,
            showValidation,
            onUpdate,
            onMove,
            onRemove,
          },
          draggable: true,
          selectable: false,
          ariaLabel: `Đích ${index + 1}: ${provider?.name ?? target.providerName ?? "chưa chọn provider"}, model ${target.model || "chưa chọn"}`,
        };
      }),
      {
        id: "route-response",
        type: "routeNode",
        position: { x: responseX, y: endpointY },
        data: {
          kind: "response",
          title: "Client response",
          caption: `model: ${routeSlug || "model-slug"}`,
        },
        draggable: false,
        selectable: false,
        ariaLabel: "Phản hồi về client",
      },
    ];
  }, [editable, endpoint, endpointY, onMove, onRemove, onUpdate, positions, providers, routeName, routeSlug, showValidation, targetY, targets]);

  const edges = useMemo<Edge[]>(() => {
    const sequence = ["route-request", ...targets.map((target) => `route-target-${target.uid}`), "route-response"];
    return sequence.slice(0, -1).map((source, index) => ({
      id: `route-edge-${source}-${sequence[index + 1]}`,
      source,
      target: sequence[index + 1],
      type: "smoothstep",
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
      style: { strokeWidth: 2 },
      className: targets.length ? "route-flow-edge" : "route-flow-edge route-flow-edge--empty",
      selectable: false,
    }));
  }, [targets]);

  const handleNodeChanges = useCallback((changes: NodeChange<RouteFlowNode>[]) => {
    setPositions((current) => {
      let next = current;
      for (const change of changes) {
        if (change.type !== "position" || !change.position) continue;
        if (next === current) next = { ...current };
        next[change.id] = change.position;
      }
      return next;
    });
  }, []);

  return (
    <div className={`route-graph-shell ${editable ? "route-graph-shell--editor" : ""}`}>
      <ReactFlow<RouteFlowNode, Edge>
        nodes={nodes}
        edges={edges}
        nodeTypes={routeNodeTypes}
        onNodesChange={handleNodeChanges}
        fitView
        fitViewOptions={{ padding: 0.24, maxZoom: 1 }}
        minZoom={0.28}
        maxZoom={1.55}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnDoubleClick={false}
        panOnScroll
        deleteKeyCode={null}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="var(--route-graph-grid)" gap={20} size={1.2} />
        <Controls showInteractive={false} />
      </ReactFlow>
      {!targets.length ? (
        <div className="route-graph-empty" role="status">
          <GitBranch aria-hidden="true" size={17} />
          <span>Chưa có đích trong tuyến</span>
        </div>
      ) : null}
    </div>
  );
}

function RouteForm({
  route,
  providers,
  saving,
  onCancel,
  onSave,
}: {
  route: RouterRoute | null;
  providers: Provider[];
  saving: boolean;
  onCancel: () => void;
  onSave: (input: RouteInput) => Promise<void>;
}) {
  const initialProtocol = route?.protocol ?? "chat";
  const [name, setName] = useState(route?.name ?? "");
  const [slug, setSlug] = useState(route?.slug ?? "");
  const [description, setDescription] = useState(route?.description ?? "");
  const [enabled, setEnabled] = useState(route?.enabled ?? true);
  const [protocol, setProtocol] = useState<RouteProtocol>(initialProtocol);
  const [slugTouched, setSlugTouched] = useState(Boolean(route));
  const [targets, setTargets] = useState<EditableTarget[]>(() => route?.targets?.length
    ? [...route.targets]
      .sort((a, b) => a.position - b.position)
      .map((target, index) => ({ ...target, uid: target.id ?? `${Date.now()}-${index}`, position: index }))
    : [newTarget(0, providersForProtocol(providers, initialProtocol))]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const compatibleProviders = useMemo(() => providersForProtocol(providers, protocol), [protocol, providers]);

  const updateTarget = useCallback((uid: string, patch: Partial<EditableTarget>) => {
    setTargets((current) => current.map((target) => target.uid === uid ? { ...target, ...patch } : target));
    setErrors((current) => ({ ...current, targets: "" }));
  }, []);

  const moveTarget = useCallback((index: number, direction: -1 | 1) => {
    setTargets((current) => {
      const destination = index + direction;
      if (destination < 0 || destination >= current.length) return current;
      const next = [...current];
      [next[index], next[destination]] = [next[destination], next[index]];
      return next.map((target, position) => ({ ...target, position }));
    });
    setErrors((current) => ({ ...current, targets: "" }));
  }, []);

  const removeTarget = useCallback((uid: string) => {
    setTargets((current) => current
      .filter((target) => target.uid !== uid)
      .map((target, position) => ({ ...target, position })));
    setErrors((current) => ({ ...current, targets: "" }));
  }, []);

  const addTarget = () => {
    setTargets((current) => [...current, newTarget(current.length, compatibleProviders)]);
    setErrors((current) => ({ ...current, targets: "" }));
  };

  const changeProtocol = (nextProtocol: RouteProtocol) => {
    const nextProviders = providersForProtocol(providers, nextProtocol);
    setProtocol(nextProtocol);
    setTargets((current) => current.map((target, position) => {
      const currentProvider = nextProviders.find((provider) => provider.id === target.providerId);
      if (currentProvider) return { ...target, position };
      const replacement = preferredProvider(nextProviders);
      return {
        ...target,
        providerId: replacement?.id ?? "",
        model: modelForProvider(target.model, replacement),
        position,
      };
    }));
    setErrors((current) => ({ ...current, targets: "" }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = "Nhập tên tuyến.";
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) nextErrors.slug = "Chỉ dùng chữ thường, số và dấu gạch ngang.";
    if (!targets.length) nextErrors.targets = "Tuyến cần ít nhất một đích.";
    if (targets.some((target) => !target.providerId || !target.model.trim() || !compatibleProviders.some((provider) => provider.id === target.providerId))) {
      nextErrors.targets = "Hoàn tất provider và model trên các node được đánh dấu.";
    }
    if (Object.keys(nextErrors).length) { setErrors(nextErrors); return; }
    await onSave({
      name: name.trim(),
      slug,
      description: description.trim(),
      enabled,
      protocol,
      targets: targets.map((target, position) => ({
        providerId: target.providerId,
        model: target.model.trim(),
        position,
      })),
    });
  };

  const graphKey = `${protocol}|${targets.map((target) => target.uid).join("|")}`;

  return (
    <form id="route-form" className="form-stack" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Tên tuyến" tooltip="Tên hiển thị trong dashboard, ví dụ: 'Lập trình', 'Sáng tạo nội dung'." error={errors.name}>
          <input
            autoFocus
            value={name}
            placeholder="Ví dụ: Lập trình"
            onChange={(event) => {
              const value = event.target.value;
              setName(value);
              setErrors((current) => ({ ...current, name: "" }));
              if (!slugTouched) setSlug(slugify(value));
            }}
          />
        </Field>
        <Field label="Slug model" error={errors.slug} hint="Client gửi giá trị này trong trường model.">
          <input
            value={slug}
            placeholder="lap-trinh"
            onChange={(event) => {
              setSlugTouched(true);
              setSlug(slugify(event.target.value));
              setErrors((current) => ({ ...current, slug: "" }));
            }}
          />
          <HelpTooltip text="Slug là giá trị client gửi trong trường 'model' khi gọi API. Ví dụ: client gửi model: 'lap-trinh' → router tìm route có slug 'lap-trinh' → thử provider theo thứ tự fallback." />
        </Field>
      </div>
      <Field label="Mô tả">
        <textarea rows={2} value={description} placeholder="Mục đích của tuyến này, ví dụ: 'Dùng cho coding và phân tích dữ liệu'" onChange={(event) => setDescription(event.target.value)} />
      </Field>
      <Field label="Giao thức đầu vào" tooltip="Loại API endpoint mà route này sẽ lắng nghe. Chat dùng /v1/chat/completions, Messages dùng /v1/messages (Anthropic format).">
        <fieldset className="route-protocol-field">
          <legend>Giao thức đầu vào</legend>
        <div className="route-protocol-row">
          <div className="route-protocol-segmented" role="radiogroup" aria-label="Giao thức API của tuyến">
            {PROTOCOLS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={protocol === item.value}
                className={protocol === item.value ? "is-active" : ""}
                onClick={() => changeProtocol(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <code>{protocolMeta(protocol).endpoint}</code>
        </div>
        </fieldset>
      </Field>
      <label className="switch-row">
        <div><strong>Kích hoạt tuyến</strong><span>Cho phép API nhận slug này làm model.</span></div>
        <Toggle checked={enabled} onChange={setEnabled} label="Kích hoạt tuyến" />
      </label>

      <div className="route-graph-editor">
        <div className="route-graph-editor__heading">
          <div>
            <strong>Thứ tự fallback</strong>
            <span>{targets.length} đích · ưu tiên từ 1 đến {Math.max(targets.length, 1)}</span>
            <HelpTooltip text="Router sẽ thử đích số 1 trước. Nếu số 1 lỗi (401, 429, 5xx), tự động chuyển sang số 2, rồi số 3... Bạn có thể kéo thả node để sắp xếp lại thứ tự." />
          </div>
          <Button type="button" icon={Plus} onClick={addTarget}>Thêm đích</Button>
        </div>
        {errors.targets ? <div className="field__message" role="alert">{errors.targets}</div> : null}
        {!providers.length ? <div className="inline-alert">Cần tạo provider trước khi cấu hình tuyến.</div> : !compatibleProviders.length ? (
          <div className="inline-alert">Chưa có provider hỗ trợ giao thức {protocolMeta(protocol).label}.</div>
        ) : null}
        <RouteGraphCanvas
          key={graphKey}
          targets={targets}
          providers={compatibleProviders}
          routeName={name || "Tuyến mới"}
          routeSlug={slug}
          protocol={protocol}
          editable
          showValidation={Boolean(errors.targets)}
          onUpdate={updateTarget}
          onMove={moveTarget}
          onRemove={removeTarget}
        />
      </div>
      <div className="mobile-form-actions">
        <Button type="button" onClick={onCancel}>Hủy</Button>
        <Button type="submit" variant="primary" disabled={saving || !compatibleProviders.length}>{saving ? "Đang lưu" : "Lưu tuyến"}</Button>
      </div>
    </form>
  );
}

function savedTargets(route: RouterRoute): EditableTarget[] {
  return [...(route.targets ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((target, index) => ({ ...target, uid: target.id ?? `${route.id}-${index}`, position: index }));
}

export function RoutesView({ notify }: { notify: Notify }) {
  const [routes, setRoutes] = useState<RouterRoute[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<{ open: boolean; route: RouterRoute | null }>({ open: false, route: null });
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RouterRoute | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [routeData, providerData] = await Promise.all([api.routes(), api.providers()]);
      setRoutes(Array.isArray(routeData) ? routeData : []);
      setProviders(Array.isArray(providerData) ? providerData : []);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const sortedRoutes = useMemo(
    () => [...routes].sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name, "vi")),
    [routes],
  );
  useEffect(() => {
    setSelectedRouteId((current) => sortedRoutes.some((route) => route.id === current) ? current : sortedRoutes[0]?.id ?? "");
  }, [sortedRoutes]);
  const selectedRoute = sortedRoutes.find((route) => route.id === selectedRouteId) ?? sortedRoutes[0];

  const save = async (input: RouteInput) => {
    setSaving(true);
    try {
      if (editor.route) {
        await api.updateRoute(editor.route.id, input);
        notify("success", "Đã cập nhật tuyến fallback.");
      } else {
        await api.createRoute(input);
        notify("success", "Đã tạo tuyến fallback.");
      }
      setEditor({ open: false, route: null });
      await load();
    } catch (requestError) {
      notify("error", errorMessage(requestError));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (route: RouterRoute, enabled: boolean) => {
    setBusyId(route.id);
    setRoutes((current) => current.map((item) => item.id === route.id ? { ...item, enabled } : item));
    try {
      await api.updateRoute(route.id, {
        name: route.name,
        slug: route.slug,
        description: route.description,
        enabled,
        protocol: route.protocol ?? "chat",
        targets: [...(route.targets ?? [])]
          .sort((a, b) => a.position - b.position)
          .map((target, position) => ({ providerId: target.providerId, model: target.model, position })),
      });
      notify("success", enabled ? "Đã bật tuyến." : "Đã tắt tuyến.");
    } catch (requestError) {
      setRoutes((current) => current.map((item) => item.id === route.id ? { ...item, enabled: route.enabled } : item));
      notify("error", errorMessage(requestError));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await api.deleteRoute(deleteTarget.id);
      notify("success", "Đã xóa tuyến.");
      setDeleteTarget(null);
      await load();
    } catch (requestError) {
      notify("error", errorMessage(requestError));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Tuyến fallback"
        description="Ánh xạ một model công khai tới chuỗi provider có thứ tự."
        actions={(
          <>
            <Button icon={RefreshCw} onClick={() => void load()} disabled={loading}>Làm mới</Button>
            <Button variant="primary" icon={Plus} onClick={() => setEditor({ open: true, route: null })}>Tạo tuyến</Button>
          </>
        )}
      />
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={() => void load()} /> : !routes.length ? (
        <EmptyState
          title="Chưa có tuyến fallback"
          detail="Tạo một slug model và xếp thứ tự provider sẽ được thử."
          action={<Button variant="primary" icon={Plus} disabled={!providers.length} onClick={() => setEditor({ open: true, route: null })}>Tạo tuyến</Button>}
        />
      ) : (
        <>
          {selectedRoute ? (
            <section className="route-topology" aria-labelledby="route-topology-title">
              <header className="route-topology__header">
                <div>
                  <span className="route-topology__eyebrow">ROUTE TOPOLOGY</span>
                  <h2 id="route-topology-title">{selectedRoute.name}</h2>
                  <p>{selectedRoute.description || `model: ${selectedRoute.slug}`}</p>
                </div>
                <div className="route-topology__toolbar">
                  <select
                    value={selectedRoute.id}
                    aria-label="Chọn tuyến để xem"
                    onChange={(event) => setSelectedRouteId(event.target.value)}
                  >
                    {sortedRoutes.map((route) => <option key={route.id} value={route.id}>{route.name} · {route.slug}</option>)}
                  </select>
                  <Button icon={Pencil} onClick={() => setEditor({ open: true, route: selectedRoute })}>Sửa tuyến</Button>
                </div>
              </header>
              <RouteGraphCanvas
                key={`saved-${selectedRoute.id}-${selectedRoute.protocol}-${selectedRoute.targets.map((target) => target.id ?? `${target.providerId}-${target.position}`).join("|")}`}
                targets={savedTargets(selectedRoute)}
                providers={providers}
                routeName={selectedRoute.name}
                routeSlug={selectedRoute.slug}
                protocol={selectedRoute.protocol ?? "chat"}
              />
              <footer className="route-topology__footer">
                <StatusBadge tone={selectedRoute.enabled ? "success" : "neutral"}>{selectedRoute.enabled ? "Đang chạy" : "Đã tắt"}</StatusBadge>
                <span><strong>{selectedRoute.targets.length}</strong> đích</span>
                <span>POST <code>{protocolMeta(selectedRoute.protocol ?? "chat").endpoint}</code></span>
                <CopyButton value={selectedRoute.slug} label="Sao chép slug model" />
              </footer>
            </section>
          ) : null}

          <div className="route-list">
            {sortedRoutes.map((route) => {
              const ordered = [...(route.targets ?? [])].sort((a, b) => a.position - b.position);
              const endpoint = `${window.location.origin}${protocolMeta(route.protocol ?? "chat").endpoint}`;
              return (
                <article className="route-card" key={route.id}>
                  <header className="route-card__header">
                    <div className="primary-cell">
                      <span className="route-mark"><Route size={17} /></span>
                      <div><strong>{route.name}</strong><code>{route.slug}</code></div>
                    </div>
                    <div className="route-card__controls">
                      <StatusBadge tone={route.enabled ? "success" : "neutral"}>{route.enabled ? "Đang chạy" : "Đã tắt"}</StatusBadge>
                      <Toggle checked={route.enabled} disabled={busyId === route.id} onChange={(enabled) => void toggle(route, enabled)} label={`${route.enabled ? "Tắt" : "Bật"} ${route.name}`} />
                      <IconButton label={`Sửa ${route.name}`} icon={Pencil} onClick={() => setEditor({ open: true, route })} />
                      <IconButton label={`Xóa ${route.name}`} icon={Trash2} variant="danger" onClick={() => setDeleteTarget(route)} />
                    </div>
                  </header>
                  {route.description ? <p className="route-card__description">{route.description}</p> : null}
                  <div className="fallback-flow" aria-label={`Thứ tự fallback của ${route.name}`}>
                    {ordered.length ? ordered.map((target, index) => {
                      const provider = providers.find((item) => item.id === target.providerId);
                      const providerName = target.providerName ?? provider?.name ?? "Provider không tồn tại";
                      return (
                        <div className="fallback-step" key={target.id ?? `${target.providerId}-${index}`}>
                          <span>{index + 1}</span>
                          <ProviderLogo logo={provider?.logo} name={providerName} brandColor={provider?.brandColor} size="small" />
                          <div><strong>{providerName}</strong><code>{target.model}</code></div>
                          {index < ordered.length - 1 ? <GitBranch aria-hidden="true" size={16} /> : null}
                        </div>
                      );
                    }) : <span className="muted">Chưa có đích.</span>}
                  </div>
                  <footer className="route-card__footer">
                    <span>POST <code>{endpoint}</code> · model <code>{route.slug}</code></span>
                    <CopyButton value={route.slug} label="Sao chép slug model" />
                  </footer>
                </article>
              );
            })}
          </div>
        </>
      )}

      <Modal
        open={editor.open}
        size="large"
        title={editor.route ? "Sửa tuyến fallback" : "Tạo tuyến fallback"}
        description="Mỗi yêu cầu sẽ thử lần lượt các đích theo thứ tự ưu tiên trên canvas."
        onClose={() => !saving && setEditor({ open: false, route: null })}
        footer={(
          <>
            <Button onClick={() => setEditor({ open: false, route: null })} disabled={saving}>Hủy</Button>
            <Button form="route-form" type="submit" variant="primary" disabled={saving || !providers.length}>{saving ? "Đang lưu" : "Lưu tuyến"}</Button>
          </>
        )}
      >
        <RouteForm
          key={editor.route?.id ?? "new"}
          route={editor.route}
          providers={providers}
          saving={saving}
          onCancel={() => setEditor({ open: false, route: null })}
          onSave={save}
        />
      </Modal>
      <Modal
        open={Boolean(deleteTarget)}
        size="small"
        title="Xóa tuyến?"
        description="Slug model này sẽ ngừng nhận yêu cầu ngay lập tức."
        onClose={() => !busyId && setDeleteTarget(null)}
        footer={(
          <>
            <Button onClick={() => setDeleteTarget(null)} disabled={Boolean(busyId)}>Hủy</Button>
            <Button variant="danger" icon={Trash2} disabled={Boolean(busyId)} onClick={() => void remove()}>{busyId ? "Đang xóa" : "Xóa tuyến"}</Button>
          </>
        )}
      >
        <p>Xóa tuyến <strong>{deleteTarget?.name}</strong> không xóa các provider bên trong.</p>
      </Modal>
    </>
  );
}
