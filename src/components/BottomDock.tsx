import type { ReactNode } from 'react';
import { ChevronDown, ChevronUp, History, Lightbulb, ListFilter, Newspaper, Sparkles, Trophy } from 'lucide-react';
import { cn } from '../lib/format';

export type DockTab = 'pulse' | 'screener' | 'news' | 'ideas' | 'replay' | 'aciertos';

interface BottomDockProps {
  open: boolean;
  tab: DockTab;
  onTabChange: (tab: DockTab) => void;
  onToggleOpen: () => void;
  replayActive: boolean;
  tabClassName?: string;
  children: ReactNode;
}

const TABS: Array<{ id: DockTab; label: string; Icon: typeof Sparkles; accent?: boolean }> = [
  { id: 'pulse', label: 'Pulse AI', Icon: Sparkles, accent: true },
  { id: 'aciertos', label: 'Aciertos', Icon: Trophy },
  { id: 'screener', label: 'Screener', Icon: ListFilter },
  { id: 'news', label: 'Noticias', Icon: Newspaper },
  { id: 'ideas', label: 'Ideas', Icon: Lightbulb },
  { id: 'replay', label: 'Replay', Icon: History },
];

export default function BottomDock({ open, tab, onTabChange, onToggleOpen, replayActive, tabClassName, children }: BottomDockProps) {
  return (
    <section className={cn('bottom-dock', tabClassName, open && 'open')} aria-label="Panel inferior">
      <div className="dock-tabs">
        <div className="dock-tabs-list" role="tablist">
          {TABS.map(({ id, label, Icon, accent }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={open && tab === id}
              className={cn('dock-tab', open && tab === id && 'active', accent && 'accent')}
              onClick={() => onTabChange(id)}
            >
              <Icon size={14} />
              <span>{label}</span>
              {id === 'pulse' ? <span className="dock-ai-dot" /> : null}
              {id === 'replay' && replayActive ? <span className="dock-live-dot" title="Replay activo" /> : null}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="dock-toggle"
          onClick={onToggleOpen}
          title={open ? 'Ocultar panel inferior' : 'Mostrar panel inferior'}
          aria-label={open ? 'Ocultar panel inferior' : 'Mostrar panel inferior'}
        >
          {open ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
      </div>
      <div className={cn('dock-content', !open && 'hidden')}>
        {children}
      </div>
    </section>
  );
}
