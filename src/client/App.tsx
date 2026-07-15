import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity,
  Boxes,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Menu,
  Moon,
  Route,
  ScrollText,
  ShieldCheck,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import { api, clearSession, errorMessage, getSessionToken, onUnauthorized, setSession } from "./api";
import type { ViewId } from "./types";
import { Button, IconButton, ToastViewport, type Toast } from "./ui";
import { KeysView } from "./views/KeysView";
import { LogsView } from "./views/LogsView";
import { OverviewView } from "./views/OverviewView";
import { ProvidersView } from "./views/ProvidersView";
import { RoutesView } from "./views/RoutesView";
import { useTheme, type Theme } from "./theme";

type AuthState = "checking" | "authenticated" | "guest";

const NAV_ITEMS: Array<{ id: ViewId; label: string; shortLabel: string; icon: LucideIcon }> = [
  { id: "overview", label: "Tổng quan", shortLabel: "Tổng quan", icon: Activity },
  { id: "providers", label: "Providers", shortLabel: "Providers", icon: Boxes },
  { id: "routes", label: "Tuyến fallback", shortLabel: "Tuyến", icon: Route },
  { id: "keys", label: "API keys", shortLabel: "API keys", icon: KeyRound },
  { id: "logs", label: "Nhật ký", shortLabel: "Nhật ký", icon: ScrollText },
];

function viewFromHash(): ViewId {
  const value = window.location.hash.replace(/^#\/?/, "");
  return NAV_ITEMS.some((item) => item.id === value) ? value as ViewId : "overview";
}

function ThemeButton({ theme, onToggle, className = "" }: { theme: Theme; onToggle: () => void; className?: string }) {
  const dark = theme === "dark";
  return (
    <IconButton
      className={className}
      label={dark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
      icon={dark ? Sun : Moon}
      aria-pressed={dark}
      onClick={onToggle}
    />
  );
}

function LoginScreen({ onAuthenticated, theme, onToggleTheme }: { onAuthenticated: () => void; theme: Theme; onToggleTheme: () => void }) {
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password) { setError("Nhập mật khẩu quản trị."); return; }
    setSubmitting(true); setError("");
    try {
      const session = await api.login(password);
      if (!session?.token) throw new Error("Phản hồi đăng nhập không có session token.");
      setSession(session);
      onAuthenticated();
    } catch (requestError) { setError(errorMessage(requestError)); }
    finally { setSubmitting(false); }
  };

  return (
    <main className="login-shell">
      <ThemeButton theme={theme} onToggle={onToggleTheme} className="login-theme-toggle" />
      <section className="login-context" aria-label="TrueHieu Router">
        <div className="login-context__inner">
          <div className="brand brand--login"><img src="/9router.svg" className="brand__logo-img" alt="9Router Logo" /><div><strong>TrueHieu Router</strong><small>Personal AI gateway</small></div></div>
          <div className="login-context__status"><span /><div><strong>Không gian quản trị riêng</strong><p>Providers, tuyến fallback và khóa truy cập được quản lý tại một nơi.</p></div></div>
          <div className="login-context__domain"><span>Router endpoint</span><code>{window.location.host || "truehieu.eu.cc"}</code></div>
        </div>
      </section>
      <section className="login-panel">
        <form className="login-form" onSubmit={submit}>
          <div className="login-form__icon"><LockKeyhole size={23} aria-hidden="true" /></div>
          <h1>Đăng nhập quản trị</h1>
          <p>Dùng mật khẩu dashboard đã cấu hình cho Cloudflare Worker.</p>
          <label className="field">
            <span className="field__label">Mật khẩu</span>
            <span className="password-input"><input autoFocus type={visible ? "text" : "password"} autoComplete="current-password" value={password} aria-invalid={Boolean(error)} placeholder="Nhập mật khẩu" onChange={(event) => { setPassword(event.target.value); setError(""); }} /><IconButton type="button" label={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"} icon={visible ? EyeOff : Eye} onClick={() => setVisible((current) => !current)} /></span>
          </label>
          {error ? <div className="login-error" role="alert">{error}</div> : null}
          <Button type="submit" variant="primary" disabled={submitting} className="login-submit">{submitting ? <><LoaderCircle className="spin" size={16} />Đang xác thực</> : <>Tiếp tục<ChevronRight size={16} /></>}</Button>
          <div className="login-security"><ShieldCheck size={16} aria-hidden="true" /><span>Phiên đăng nhập chỉ được giữ trong tab trình duyệt này.</span></div>
        </form>
      </section>
    </main>
  );
}

function DashboardShell({ onLogout, notify, theme, onToggleTheme }: { onLogout: () => Promise<void>; notify: (tone: Toast["tone"], message: string) => void; theme: Theme; onToggleTheme: () => void }) {
  const [view, setViewState] = useState<ViewId>(viewFromHash);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    const handleHash = () => setViewState(viewFromHash());
    window.addEventListener("hashchange", handleHash);
    return () => window.removeEventListener("hashchange", handleHash);
  }, []);

  const setView = (next: ViewId) => {
    setViewState(next);
    setMenuOpen(false);
    if (window.location.hash !== `#/${next}`) window.location.hash = `/${next}`;
    document.querySelector(".app-main")?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const logout = async () => {
    setLoggingOut(true);
    try { await onLogout(); }
    finally { setLoggingOut(false); }
  };

  const activeLabel = NAV_ITEMS.find((item) => item.id === view)?.label ?? "Tổng quan";

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? "is-open" : ""}`}>
        <div className="sidebar__top">
          <div className="brand"><img src="/9router.svg" className="brand__logo-img" alt="9Router Logo" /><div><strong>TrueHieu Router</strong><small>Cloudflare edge</small></div></div>
          <div className="sidebar__top-actions">
            <ThemeButton theme={theme} onToggle={onToggleTheme} />
            <IconButton label="Đóng menu" icon={X} className="sidebar__close" onClick={() => setMenuOpen(false)} />
          </div>
        </div>
        <nav className="sidebar__nav" aria-label="Điều hướng chính">
          <span className="nav-label">Điều hành</span>
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => <button key={id} className={view === id ? "is-active" : ""} aria-current={view === id ? "page" : undefined} onClick={() => setView(id)}><Icon size={18} strokeWidth={1.8} aria-hidden="true" /><span>{label}</span></button>)}
        </nav>
        <div className="sidebar__footer">
          <div className="edge-status"><span /><div><strong>Router online</strong><small>{window.location.host || "truehieu.eu.cc"}</small></div></div>
          <Button variant="ghost" icon={LogOut} onClick={() => void logout()} disabled={loggingOut}>{loggingOut ? "Đang đăng xuất" : "Đăng xuất"}</Button>
        </div>
      </aside>
      {menuOpen ? <button className="sidebar-scrim" aria-label="Đóng menu" onClick={() => setMenuOpen(false)} /> : null}

      <div className="app-content">
        <header className="mobile-header"><IconButton label="Mở menu" icon={Menu} onClick={() => setMenuOpen(true)} /><span>{activeLabel}</span><ThemeButton theme={theme} onToggle={onToggleTheme} /></header>
        <main className="app-main">
          <div className="content-container">
            {view === "overview" ? <OverviewView onNavigate={setView} /> : null}
            {view === "providers" ? <ProvidersView notify={notify} /> : null}
            {view === "routes" ? <RoutesView notify={notify} /> : null}
            {view === "keys" ? <KeysView notify={notify} /> : null}
            {view === "logs" ? <LogsView /> : null}
          </div>
        </main>
        <nav className="bottom-nav" aria-label="Điều hướng nhanh">
          {NAV_ITEMS.map(({ id, shortLabel, icon: Icon }) => <button key={id} className={view === id ? "is-active" : ""} aria-current={view === id ? "page" : undefined} onClick={() => setView(id)}><Icon size={18} strokeWidth={1.8} /><span>{shortLabel}</span></button>)}
        </nav>
      </div>
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>("checking");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const { theme, toggleTheme } = useTheme();

  const notify = useCallback((tone: Toast["tone"], message: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-3), { id, tone, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4500);
  }, []);

  useEffect(() => onUnauthorized(() => {
    setAuth("guest");
    notify("error", "Phiên đăng nhập đã hết hạn.");
  }), [notify]);

  useEffect(() => {
    let active = true;
    const verify = async () => {
      if (!getSessionToken()) { if (active) setAuth("guest"); return; }
      try { await api.me(); if (active) setAuth("authenticated"); }
      catch { if (active) { clearSession(); setAuth("guest"); } }
    };
    void verify();
    return () => { active = false; };
  }, []);

  const logout = useCallback(async () => {
    try { await api.logout(); } catch { /* Local logout must still complete. */ }
    clearSession();
    setAuth("guest");
  }, []);

  const body = useMemo(() => {
    if (auth === "checking") return <div className="boot-screen"><img src="/9router.svg" className="brand__logo-img" alt="9Router Logo" /><LoaderCircle className="spin" size={22} /><span>Đang kiểm tra phiên</span></div>;
    if (auth === "guest") return <LoginScreen onAuthenticated={() => setAuth("authenticated")} theme={theme} onToggleTheme={toggleTheme} />;
    return <DashboardShell onLogout={logout} notify={notify} theme={theme} onToggleTheme={toggleTheme} />;
  }, [auth, logout, notify, theme, toggleTheme]);

  return <>{body}<ToastViewport toasts={toasts} dismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} /></>;
}
