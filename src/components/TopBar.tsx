import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Briefcase,
  CandlestickChart,
  Check,
  ChevronDown,
  Download,
  FileJson,
  Home,
  Info,
  LayoutGrid,
  PanelRight,
  RotateCcw,
  Save,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { cn, formatRelativeTime } from '../lib/format';
import { AI_SOURCE_LABELS, type AiSource, type NotificationItem } from '../types';

interface TopBarProps {
  view: 'home' | 'terminal' | 'portfolio';
  onHome: () => void;
  onTerminal: () => void;
  onPortfolio: () => void;
  buyAlerts: boolean;
  onToggleBuyAlerts: () => void;
  notifications: NotificationItem[];
  onMarkNotificationsRead: () => void;
  onClearNotifications: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenPulse: () => void;
  onSaveLayout: () => void;
  onExportLayout: () => void;
  onImportLayout: (file: File) => void;
  onResetLayout: () => void;
  rightOpen: boolean;
  onToggleRight: () => void;
  aiMode?: AiSource | null;
}

export default function TopBar({
  view,
  onHome,
  onTerminal,
  onPortfolio,
  buyAlerts,
  onToggleBuyAlerts,
  notifications,
  onMarkNotificationsRead,
  onClearNotifications,
  onOpenSearch,
  onOpenSettings,
  onOpenPulse,
  onSaveLayout,
  onExportLayout,
  onImportLayout,
  onResetLayout,
  rightOpen,
  onToggleRight,
  aiMode,
}: TopBarProps) {
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const layoutRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const externalAi = Boolean(aiMode && aiMode !== 'local');
  const unread = notifications.filter((item) => !item.read).length;

  useEffect(() => {
    if (!layoutOpen) return;
    const onDown = (event: MouseEvent) => {
      if (layoutRef.current && !layoutRef.current.contains(event.target as Node)) setLayoutOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [layoutOpen]);

  useEffect(() => {
    if (!notifOpen) return;
    onMarkNotificationsRead();
    const onDown = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) setNotifOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [notifOpen, onMarkNotificationsRead]);

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="22" height="22" fill="none">
            <path
              d="M2 17h5l2.6-7 4.2 14 3.6-17 3.8 13 2-3H30"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span className="brand-name">Pulso</span>
        <span className="brand-tag">TERMINAL</span>
      </div>

      <nav className="top-nav" aria-label="Vistas principales">
        <button
          type="button"
          className={cn('top-nav-btn', view === 'home' && 'active')}
          onClick={onHome}
          title="Ir al inicio"
          aria-current={view === 'home' ? 'page' : undefined}
        >
          <Home size={15} />
          <span className="top-nav-label">Inicio</span>
        </button>
        <button
          type="button"
          className={cn('top-nav-btn', view === 'terminal' && 'active')}
          onClick={onTerminal}
          title="Abrir el terminal de gráficos"
          aria-current={view === 'terminal' ? 'page' : undefined}
        >
          <CandlestickChart size={15} />
          <span className="top-nav-label">Terminal</span>
        </button>
        <button
          type="button"
          className={cn('top-nav-btn', view === 'portfolio' && 'active')}
          onClick={onPortfolio}
          title="Portafolio de práctica con dinero ficticio"
          aria-current={view === 'portfolio' ? 'page' : undefined}
        >
          <Briefcase size={15} />
          <span className="top-nav-label">Portafolio</span>
        </button>
      </nav>

      <button type="button" className="search-trigger" onClick={onOpenSearch}>
        <Search size={16} />
        <span className="search-trigger-text">Buscar símbolo o empresa…</span>
        <kbd>{isMac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>

      <div className="topbar-right">
        <div className="menu-anchor notif-anchor" ref={notifRef}>
          <button
            type="button"
            className={cn('top-btn icon-only buy-alert-btn', buyAlerts && 'on', notifOpen && 'active')}
            onClick={() => setNotifOpen((value) => !value)}
            title="Historial de avisos"
            aria-expanded={notifOpen}
            aria-label={unread > 0 ? `Historial de avisos (${unread} sin leer)` : 'Historial de avisos'}
          >
            {buyAlerts ? <Bell size={16} /> : <BellOff size={16} />}
            {unread > 0 ? <span className="notif-badge">{unread > 9 ? '9+' : unread}</span> : null}
          </button>
          {notifOpen ? (
            <div className="dropdown-menu notif-menu">
              <div className="notif-head">
                <strong>Historial de avisos</strong>
                <button
                  type="button"
                  className={cn('notif-toggle', buyAlerts && 'active')}
                  onClick={onToggleBuyAlerts}
                  aria-pressed={buyAlerts}
                  title={
                    buyAlerts
                      ? 'Avisos de compra activados: pulsa para desactivarlos'
                      : 'Avisos de compra desactivados: pulsa para activarlos'
                  }
                >
                  {buyAlerts ? <Bell size={12} /> : <BellOff size={12} />}
                  <span>{buyAlerts ? 'Avisos de compra: sí' : 'Avisos de compra: no'}</span>
                </button>
              </div>
              <div className="notif-list">
                {notifications.length ? (
                  notifications.map((item) => (
                    <div key={item.id} className={cn('notif-item', `notif-${item.kind}`)}>
                      <span className="notif-icon">
                        {item.kind === 'alert' ? (
                          <BellRing size={14} />
                        ) : item.kind === 'success' ? (
                          <Check size={14} />
                        ) : item.kind === 'error' ? (
                          <AlertTriangle size={14} />
                        ) : (
                          <Info size={14} />
                        )}
                      </span>
                      <div className="notif-body">
                        <strong>{item.title}</strong>
                        {item.message ? <span>{item.message}</span> : null}
                        <time dateTime={new Date(item.at).toISOString()}>{formatRelativeTime(new Date(item.at).toISOString())}</time>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="notif-empty">
                    <Bell size={18} />
                    <span>Aún no hay avisos. Aquí verás las oportunidades de compra y los demás avisos de Pulso.</span>
                  </div>
                )}
              </div>
              {notifications.length ? (
                <button type="button" className="notif-clear" onClick={onClearNotifications}>
                  <Trash2 size={13} />
                  <span>Vaciar historial</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <button type="button" className="pulse-pill" onClick={onOpenPulse} title="Abrir Pulse AI">
          <Sparkles size={15} />
          <span>Pulse AI</span>
          <i
            className={cn('status-dot', externalAi && 'live')}
            title={
              externalAi && aiMode
                ? `Modelo externo conectado (${AI_SOURCE_LABELS[aiMode]})`
                : 'Motor local: regla técnica de pulso-ai + análisis propio'
            }
          />
        </button>

        {view === 'terminal' ? (
          <>
        <div className="menu-anchor" ref={layoutRef}>
          <button
            type="button"
            className={cn('top-btn', layoutOpen && 'active')}
            onClick={() => setLayoutOpen((v) => !v)}
            title="Diseño y diseño guardado"
          >
            <LayoutGrid size={16} />
            <span className="top-btn-label">Diseño</span>
            <ChevronDown size={13} className="chev" />
          </button>
          {layoutOpen ? (
            <div className="dropdown-menu layout-menu">
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSaveLayout();
                  setLayoutOpen(false);
                }}
              >
                <Save size={15} />
                <span>Guardar diseño actual</span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onExportLayout();
                  setLayoutOpen(false);
                }}
              >
                <Download size={15} />
                <span>Exportar diseño (.json)</span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  fileRef.current?.click();
                  setLayoutOpen(false);
                }}
              >
                <Upload size={15} />
                <span>Importar diseño (.json)</span>
              </button>
              <div className="dropdown-sep" />
              <button
                type="button"
                className="dropdown-item danger"
                onClick={() => {
                  onResetLayout();
                  setLayoutOpen(false);
                }}
              >
                <RotateCcw size={15} />
                <span>Restablecer diseño</span>
              </button>
              <div className="dropdown-foot">
                <FileJson size={13} />
                <span>El diseño se guarda solo en este navegador.</span>
              </div>
            </div>
          ) : null}
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onImportLayout(file);
              event.target.value = '';
            }}
          />
        </div>

        <button type="button" className="top-btn icon-only" onClick={onOpenSettings} title="Ajustes del gráfico">
          <Settings size={17} />
        </button>
        <button
          type="button"
          className={cn('top-btn icon-only', rightOpen && 'active')}
          onClick={onToggleRight}
          title={rightOpen ? 'Ocultar panel derecho' : 'Mostrar panel derecho'}
        >
          <PanelRight size={17} />
        </button>
          </>
        ) : null}
      </div>
    </header>
  );
}
