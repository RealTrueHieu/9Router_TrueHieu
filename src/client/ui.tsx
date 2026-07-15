import { useEffect, useId, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  Clipboard,
  Inbox,
  Info,
  LoaderCircle,
  RefreshCw,
  X,
  type LucideIcon,
} from "lucide-react";

export type Toast = {
  id: number;
  tone: "success" | "error" | "info";
  message: string;
};

export function Button({
  variant = "secondary",
  icon: Icon,
  children,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  icon?: LucideIcon;
}) {
  return (
    <button className={`button button--${variant} ${className}`.trim()} {...props}>
      {Icon ? <Icon aria-hidden="true" size={16} strokeWidth={1.8} /> : null}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  icon: Icon,
  variant = "ghost",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  icon: LucideIcon;
  variant?: "ghost" | "danger" | "secondary";
}) {
  return (
    <button
      className={`icon-button icon-button--${variant} ${className}`.trim()}
      title={label}
      aria-label={label}
      {...props}
    >
      <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
    </button>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <label className={`toggle ${disabled ? "is-disabled" : ""}`} title={label}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="toggle__track" aria-hidden="true"><span /></span>
      <span className="sr-only">{label}</span>
    </label>
  );
}

export function StatusBadge({
  tone,
  children,
}: {
  tone: "success" | "warning" | "danger" | "neutral" | "info";
  children: ReactNode;
}) {
  return <span className={`status status--${tone}`}>{children}</span>;
}

export function Modal({
  open,
  title,
  description,
  children,
  footer,
  onClose,
  size = "medium",
}: {
  open: boolean;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  size?: "small" | "medium" | "large";
}) {
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section
        className={`modal modal--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
      >
        <header className="modal__header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          <IconButton label="Đóng" icon={X} onClick={onClose} />
        </header>
        <div className="modal__body">{children}</div>
        {footer ? <footer className="modal__footer">{footer}</footer> : null}
      </section>
    </div>,
    document.body,
  );
}

export function LoadingState({ label = "Đang tải dữ liệu" }: { label?: string }) {
  return (
    <div className="state-block" role="status">
      <LoaderCircle className="spin" aria-hidden="true" size={22} />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="state-block state-block--empty">
      <Inbox aria-hidden="true" size={24} />
      <strong>{title}</strong>
      <span>{detail}</span>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state-block state-block--error" role="alert">
      <AlertCircle aria-hidden="true" size={24} />
      <strong>Không tải được dữ liệu</strong>
      <span>{message}</span>
      {onRetry ? <Button icon={RefreshCw} onClick={onRetry}>Thử lại</Button> : null}
    </div>
  );
}

export function CopyButton({ value, label = "Sao chép" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };
  return <IconButton label={copied ? "Đã sao chép" : label} icon={copied ? Check : Clipboard} onClick={copy} />;
}

export function ToastViewport({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  return createPortal(
    <div className="toast-viewport" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.tone}`} role={toast.tone === "error" ? "alert" : "status"}>
          {toast.tone === "success" ? <Check aria-hidden="true" size={17} /> : <AlertCircle aria-hidden="true" size={17} />}
          <span>{toast.message}</span>
          <IconButton label="Đóng thông báo" icon={X} onClick={() => dismiss(toast.id)} />
        </div>
      ))}
    </div>,
    document.body,
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions ? <div className="page-header__actions">{actions}</div> : null}
    </header>
  );
}

export function Field({
  label,
  hint,
  error,
  tooltip,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  tooltip?: string;
  children: ReactNode;
}) {
  return (
    <label className={`field ${error ? "field--error" : ""}`}>
      <span className="field__label">
        {label}
        {tooltip ? <span className="field__tooltip" title={tooltip}><Info size={14} /></span> : null}
      </span>
      {children}
      {error ? <span className="field__message">{error}</span> : hint ? <span className="field__hint">{hint}</span> : null}
    </label>
  );
}

export function HelpTooltip({ text, label = "Hướng dẫn" }: { text: string; label?: string }) {
  return (
    <span className="help-tooltip" title={text} aria-label={label}>
      <Info size={14} />
    </span>
  );
}

