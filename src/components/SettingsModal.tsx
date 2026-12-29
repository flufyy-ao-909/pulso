import type { ReactNode } from 'react';
import { Activity, Gauge, Info, Layers, LayoutGrid, Minus, Sparkles } from 'lucide-react';
import Modal from './Modal';
import { AI_SOURCE_LABELS, type AiSource, type ChartSettings } from '../types';
import { cn } from '../lib/format';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: ChartSettings;
  onChange: (next: ChartSettings) => void;
  aiMode: AiSource | null;
}

interface ToggleRowProps {
  icon: ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}

function ToggleRow({ icon, title, description, checked, onChange }: ToggleRowProps) {
  return (
    <div className="setting-row">
      <span className="setting-icon">{icon}</span>
      <div className="setting-text">
        <strong>{title}</strong>
        <span>{description}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        className={cn('switch', checked && 'on')}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-knob" />
      </button>
    </div>
  );
}

export default function SettingsModal({ open, onClose, settings, onChange, aiMode }: SettingsModalProps) {
  const update = (patch: Partial<ChartSettings>) => onChange({ ...settings, ...patch });
  const externalAi = Boolean(aiMode && aiMode !== 'local');

  return (
    <Modal open={open} onClose={onClose} width={560} title="Ajustes" subtitle="Personaliza el gráfico y consulta el estado de la terminal.">
      <div className="settings-section">
        <div className="section-label">Apariencia del gráfico</div>
        <ToggleRow
          icon={<LayoutGrid size={17} />}
          title="Cuadrícula"
          description="Muestra líneas de referencia horizontales y verticales."
          checked={settings.grid}
          onChange={(value) => update({ grid: value })}
        />
        <ToggleRow
          icon={<Layers size={17} />}
          title="Marca de agua"
          description="Muestra el símbolo y la temporalidad en el fondo del gráfico."
          checked={settings.watermark}
          onChange={(value) => update({ watermark: value })}
        />
        <ToggleRow
          icon={<Activity size={17} />}
          title="Escala logarítmica"
          description="Útil para comparar movimientos porcentuales en rangos amplios."
          checked={settings.logScale}
          onChange={(value) => update({ logScale: value })}
        />
        <ToggleRow
          icon={<Minus size={17} />}
          title="Línea de último precio"
          description="Dibuja una línea punteada en el precio actual."
          checked={settings.lastPriceLine}
          onChange={(value) => update({ lastPriceLine: value })}
        />
      </div>

      <div className="settings-section">
        <div className="section-label">Pulse AI</div>
        <div className="settings-info-card">
          <span className="info-card-icon pulse">
            <Sparkles size={17} />
          </span>
          <div>
            <strong>
              {externalAi && aiMode
                ? `Modelo externo conectado (${AI_SOURCE_LABELS[aiMode]})`
                : 'Motor local: IA de pulso-ai + análisis técnico'}
            </strong>
            <span>
              {externalAi
                ? `Pulse AI usa ${aiMode ? AI_SOURCE_LABELS[aiMode] : 'el modelo externo'} para el chat y la señal estructurada de tu extensión pulso-ai: voto técnico, confianza, motivos, plan con stop y objetivo, y registro de aciertos. Si el modelo falla, responde el motor local.`
                : 'Pulse AI aplica la regla técnica de tu extensión pulso-ai (voto COMPRAR/VENDER/ESPERAR por perfil y temporalidad mayor) y calcula tendencia, momento, niveles y escenarios con velas reales. Para añadir un modelo generativo, define GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY o ARK_API_KEY + ARK_MODEL en el servidor.'}
            </span>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="section-label">Datos de mercado</div>
        <div className="settings-info-card">
          <span className="info-card-icon">
            <Gauge size={17} />
          </span>
          <div>
            <strong>Datos en vivo y bajo demanda</strong>
            <span>
              Cripto se obtiene de Binance (velas y cotizaciones en tiempo real por WebSocket). Acciones, ETF, índices, divisas y
              materias primas se obtienen de Yahoo Finance: la vela en curso y el precio se actualizan cada pocos segundos, aunque
              los datos pueden tener retraso. Esta app es una demostración educativa.
            </span>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="section-label">Atajos de teclado</div>
        <div className="shortcut-grid">
          <div>
            <span>Buscar símbolo</span>
            <span>
              <kbd>Ctrl</kbd>
              <kbd>K</kbd>
            </span>
          </div>
          <div>
            <span>Cancelar dibujo o cerrar menú</span>
            <span>
              <kbd>Esc</kbd>
            </span>
          </div>
          <div>
            <span>Enviar pregunta a Pulse AI</span>
            <span>
              <kbd>Enter</kbd>
            </span>
          </div>
          <div>
            <span>Navegar resultados de búsqueda</span>
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd>
            </span>
          </div>
          <div>
            <span>Desplazar y hacer zoom en el gráfico</span>
            <span>
              <kbd>Rueda</kbd>
              <kbd>Arrastrar</kbd>
            </span>
          </div>
        </div>
      </div>

      <div className="form-note">
        <Info size={14} />
        <span>Los cambios se aplican al instante y se guardan en este navegador.</span>
      </div>

      <div className="modal-actions">
        <span />
        <button type="button" className="btn primary" onClick={onClose}>
          Hecho
        </button>
      </div>
    </Modal>
  );
}
