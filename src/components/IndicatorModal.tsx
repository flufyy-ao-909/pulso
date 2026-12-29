import { useEffect, useState } from 'react';
import { Check, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import Modal from './Modal';
import {
  DEFAULT_INDICATORS,
  INDICATOR_DEFS,
  INDICATOR_DEF_MAP,
  INDICATOR_GROUPS,
  indicatorLabel,
  resolveIndicator,
  type IndicatorConfig,
  type IndicatorId,
} from '../lib/indicators';
import { cn } from '../lib/format';

interface IndicatorModalProps {
  open: boolean;
  onClose: () => void;
  indicators: IndicatorConfig[];
  onApply: (next: IndicatorConfig[]) => void;
}

export default function IndicatorModal({ open, onClose, indicators, onApply }: IndicatorModalProps) {
  const [draft, setDraft] = useState<IndicatorConfig[]>(indicators);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) {
      setDraft(indicators.map((c) => ({ ...c })));
      setQuery('');
    }
  }, [open, indicators]);

  const activeIds = new Set(draft.map((c) => c.id));
  const q = query.trim().toLowerCase();
  const filteredDefs = INDICATOR_DEFS.filter((def) => {
    if (!q) return true;
    return `${def.name} ${def.shortName} ${def.description} ${def.group}`.toLowerCase().includes(q);
  });

  const addIndicator = (id: IndicatorId) => {
    if (activeIds.has(id)) return;
    const def = INDICATOR_DEF_MAP[id];
    setDraft((prev) => [...prev, { id, variant: def?.defaults.variant }]);
  };

  const removeIndicator = (id: IndicatorId) => {
    setDraft((prev) => prev.filter((c) => c.id !== id));
  };

  const updateParam = (id: IndicatorId, key: 'period' | 'period2' | 'period3', value: number, min: number, max: number) => {
    const safe = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
    setDraft((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const def = INDICATOR_DEF_MAP[id];
        return { ...c, [key]: safe, color: c.color ?? def.defaults.color };
      }),
    );
  };

  const updateVariant = (id: IndicatorId, value: string) => {
    setDraft((prev) => prev.map((c) => (c.id === id ? { ...c, variant: value } : c)));
  };

  const apply = () => {
    onApply(draft.map((c) => ({ ...c })));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={880}
      title="Indicadores y estrategias"
      subtitle="Añade indicadores, estudios de volumen y estrategias con señales C/V al gráfico."
      className="indicator-modal"
    >
      <div className="indicator-columns">
        <div className="indicator-pane">
          <div className="pane-heading">
            <span>En el gráfico</span>
            <span className="pane-count">{draft.length}</span>
          </div>
          <div className="indicator-active-list">
            {!draft.length ? (
              <div className="empty-soft">
                <span>No hay indicadores activos.</span>
                <small>Añade uno desde la biblioteca de la derecha.</small>
              </div>
            ) : null}
            {draft.map((config) => {
              const def = INDICATOR_DEF_MAP[config.id];
              const resolved = resolveIndicator(config);
              return (
                <div key={config.id} className="ind-card">
                  <div className="ind-card-head">
                    <span className="ind-dot" style={{ background: resolved.color }} />
                    <div className="ind-card-title">
                      <strong>{indicatorLabel(config)}</strong>
                      <span>
                        {def.group} · {def.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="icon-btn small danger-hover"
                      onClick={() => removeIndicator(config.id)}
                      title="Quitar indicador"
                      aria-label={`Quitar ${indicatorLabel(config)}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  {def.variants?.length || def.params.length ? (
                    <div className="ind-params">
                      {def.variants?.length ? (
                        <label className="param-field param-wide">
                          <span>Modo</span>
                          <select
                            value={resolved.variant}
                            onChange={(event) => updateVariant(config.id, event.target.value)}
                          >
                            {def.variants.map((variant) => (
                              <option key={variant.value} value={variant.value}>
                                {variant.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                      {def.params.map((param) => {
                        const fallback = def.defaults[param.key] ?? param.min;
                        const value = config[param.key] ?? fallback;
                        const step = config.id === 'bb' && param.key === 'period2' ? 0.5 : 1;
                        return (
                          <label key={param.key} className="param-field">
                            <span>{param.label}</span>
                            <input
                              type="number"
                              min={param.min}
                              max={param.max}
                              step={step}
                              value={value}
                              onChange={(event) =>
                                updateParam(
                                  config.id,
                                  param.key,
                                  event.target.value === '' ? param.min : Number(event.target.value),
                                  param.min,
                                  param.max,
                                )
                              }
                            />
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="ind-noparams">Sin parámetros configurables.</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="indicator-pane library">
          <div className="pane-heading">
            <span>Biblioteca · {filteredDefs.length}</span>
            <div className="mini-search">
              <Search size={13} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filtrar indicadores…"
                aria-label="Filtrar indicadores"
              />
            </div>
          </div>
          <div className="indicator-library-list">
            {INDICATOR_GROUPS.map((group) => {
              const defs = filteredDefs.filter((def) => def.group === group);
              if (!defs.length) return null;
              return (
                <div key={group} className="lib-group">
                  <div className="lib-group-title">
                    <span>{group}</span>
                    <small>{defs.length}</small>
                  </div>
                  {defs.map((def) => {
                    const active = activeIds.has(def.id);
                    return (
                      <button
                        key={def.id}
                        type="button"
                        className={cn('lib-card', active && 'active')}
                        onClick={() => addIndicator(def.id)}
                        disabled={active}
                      >
                        <span className="ind-dot" style={{ background: def.defaults.color }} />
                        <div className="lib-card-text">
                          <strong>{def.name}</strong>
                          <span>{def.description}</span>
                          <small>
                            {def.pane === 'sub' ? 'Panel inferior' : 'Sobre el precio'}
                            {def.shortName ? ` · ${def.shortName}` : ''}
                          </small>
                        </div>
                        <span className={cn('lib-add', active && 'done')}>
                          {active ? <Check size={15} /> : <Plus size={15} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {!filteredDefs.length ? (
              <div className="empty-soft">
                <span>Sin coincidencias.</span>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={() => setDraft(DEFAULT_INDICATORS.map((c) => ({ ...c })))}>
          <RotateCcw size={14} /> Restablecer
        </button>
        <div className="modal-actions-right">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn primary" onClick={apply}>
            Aplicar indicadores
          </button>
        </div>
      </div>
    </Modal>
  );
}
