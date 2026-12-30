import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Briefcase,
  CandlestickChart,
  ChevronDown,
  Download,
  FileJson,
  Home,
  LayoutGrid,
  PanelRight,
  RotateCcw,
  Save,
  Search,
  Settings,
  Sparkles,
  Upload,
} from 'lucide-react';
import { cn } from '../lib/format';
import { AI_SOURCE_LABELS, type AiSource } from '../types';

interface TopBarProps {
  view: 'home' | 'terminal' | 'portfolio';
  onHome: () => void;
  onTerminal: () => void;
  onPortfolio: () => void;
  buyAlerts: boolean;
  onToggleBuyAlerts: () => void;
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
  const layoutRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const externalAi = Boolean(aiMode && aiMode !== 'local');

  useEffect(() => {
    if (!layoutOpen) return;
    const onDown = (event: MouseEvent) => {
      if (layoutRef.current && !layoutRef.current.contains(event.target as Node)) setLayoutOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [layoutOpen]);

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
        <button
          type="button"
          className={cn('top-btn icon-only buy-alert-btn', buyAlerts && 'active')}
          onClick={onToggleBuyAlerts}
          title={
            buyAlerts
              ? 'Avisos de compra activados: te avisaré cuando un activo destaque para comprar'
              : 'Avisos de compra desactivados'
          }
          aria-pressed={buyAlerts}
        >
          {buyAlerts ? <Bell size={16} /> : <BellOff size={16} />}
        </button>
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
