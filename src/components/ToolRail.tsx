import {
  AlignJustify,
  ArrowUpRight,
  Eye,
  EyeOff,
  Magnet,
  Minus,
  MousePointer2,
  MoveVertical,
  Ruler,
  SlidersHorizontal,
  Square,
  SquareArrowDown,
  SquareArrowUp,
  Trash2,
  TrendingUp,
  Type,
  Undo2,
} from 'lucide-react';
import type { Tool } from '../types';
import { cn } from '../lib/format';

interface ToolRailProps {
  tool: Tool;
  onToolChange: (tool: Tool) => void;
  magnet: boolean;
  onToggleMagnet: () => void;
  drawingsVisible: boolean;
  onToggleDrawingsVisible: () => void;
  canUndo: boolean;
  onUndo: () => void;
  onClear: () => void;
  hasDrawings: boolean;
}

const TOOLS: Array<{ id: Tool; label: string; Icon: typeof MousePointer2 }> = [
  { id: 'cursor', label: 'Cursor (Esc)', Icon: MousePointer2 },
  { id: 'trend', label: 'Línea de tendencia', Icon: TrendingUp },
  { id: 'ray', label: 'Rayo', Icon: ArrowUpRight },
  { id: 'hline', label: 'Línea horizontal', Icon: Minus },
  { id: 'vline', label: 'Línea vertical', Icon: MoveVertical },
  { id: 'rect', label: 'Rectángulo', Icon: Square },
  { id: 'channel', label: 'Canal paralelo', Icon: SlidersHorizontal },
  { id: 'fib', label: 'Retroceso de Fibonacci', Icon: AlignJustify },
  { id: 'longPos', label: 'Posición larga (entrada y stop)', Icon: SquareArrowUp },
  { id: 'shortPos', label: 'Posición corta (entrada y stop)', Icon: SquareArrowDown },
  { id: 'text', label: 'Nota de texto', Icon: Type },
  { id: 'measure', label: 'Medir variación', Icon: Ruler },
];

export default function ToolRail({
  tool,
  onToolChange,
  magnet,
  onToggleMagnet,
  drawingsVisible,
  onToggleDrawingsVisible,
  canUndo,
  onUndo,
  onClear,
  hasDrawings,
}: ToolRailProps) {
  return (
    <aside className="tool-rail" aria-label="Herramientas de dibujo">
      <div className="tool-group">
        {TOOLS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={cn('tool-btn', tool === id && 'active')}
            onClick={() => onToolChange(id)}
            title={label}
            aria-label={label}
            aria-pressed={tool === id}
          >
            <Icon size={17} />
          </button>
        ))}
      </div>
      <div className="tool-group lower">
        <button
          type="button"
          className={cn('tool-btn', magnet && 'active')}
          onClick={onToggleMagnet}
          title={magnet ? 'Imán activado: el precio se ajusta al OHLC' : 'Imán desactivado'}
          aria-pressed={magnet}
        >
          <Magnet size={17} />
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={onUndo}
          disabled={!canUndo}
          title="Deshacer último dibujo"
          aria-label="Deshacer último dibujo"
        >
          <Undo2 size={17} />
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={onClear}
          disabled={!hasDrawings}
          title="Borrar todos los dibujos del activo"
          aria-label="Borrar todos los dibujos del activo"
        >
          <Trash2 size={17} />
        </button>
        <div className="tool-sep" />
        <button
          type="button"
          className={cn('tool-btn', !drawingsVisible && 'active')}
          onClick={onToggleDrawingsVisible}
          title={drawingsVisible ? 'Ocultar dibujos' : 'Mostrar dibujos'}
          aria-pressed={!drawingsVisible}
        >
          {drawingsVisible ? <Eye size={17} /> : <EyeOff size={17} />}
        </button>
      </div>
    </aside>
  );
}
