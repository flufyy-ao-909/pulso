import { useEffect, useState, type FormEvent } from 'react';
import { Bell, BellRing, Check, Info } from 'lucide-react';
import Modal from './Modal';
import { cn, formatPercent, formatPrice, formatSymbol, priceDecimals, shortSymbol } from '../lib/format';

interface AlertModalProps {
  open: boolean;
  onClose: () => void;
  symbol: string;
  name: string;
  currentPrice: number | null;
  onCreate: (input: { symbol: string; name: string; condition: 'above' | 'below'; price: number }) => void;
}

function initialPriceInput(price: number | null): string {
  if (price === null || !Number.isFinite(price) || price <= 0) return '';
  const digits = priceDecimals(price);
  const rounded = Number(price.toFixed(digits));
  return String(rounded);
}

export default function AlertModal({ open, onClose, symbol, name, currentPrice, onCreate }: AlertModalProps) {
  const [condition, setCondition] = useState<'above' | 'below'>('above');
  const [priceInput, setPriceInput] = useState('');
  const [error, setError] = useState('');
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');

  useEffect(() => {
    if (!open) return;
    setCondition('above');
    setPriceInput(initialPriceInput(currentPrice));
    setError('');
    if (typeof Notification === 'undefined') setPermission('unsupported');
    else setPermission(Notification.permission);
  }, [open, currentPrice]);

  const parsed = Number(priceInput);
  const valid = priceInput !== '' && Number.isFinite(parsed) && parsed > 0;

  const applyShortcut = (pct: number) => {
    if (currentPrice === null) return;
    const next = currentPrice * (1 + pct / 100);
    setPriceInput(initialPriceInput(next));
    setCondition(pct >= 0 ? 'above' : 'below');
    setError('');
  };

  const requestPermission = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
    } catch {
      setPermission(Notification.permission);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) {
      setError('Escribe un precio válido mayor que cero.');
      return;
    }
    onCreate({ symbol, name, condition, price: parsed });
    onClose();
  };

  const relative =
    valid && currentPrice ? ((parsed - currentPrice) / currentPrice) * 100 : null;

  return (
    <Modal open={open} onClose={onClose} width={460} title="Crear alerta de precio" subtitle={`${name} · ${formatSymbol(symbol)}`}>
      <form className="alert-form" onSubmit={submit}>
        <div className="alert-current">
          <span>Precio actual</span>
          <strong>{formatPrice(currentPrice)}</strong>
        </div>

        <div className="field-label">Condición</div>
        <div className="segmented">
          <button
            type="button"
            className={cn(condition === 'above' && 'active')}
            onClick={() => setCondition('above')}
          >
            Cruza por encima
          </button>
          <button
            type="button"
            className={cn(condition === 'below' && 'active')}
            onClick={() => setCondition('below')}
          >
            Cae por debajo
          </button>
        </div>

        <label className="field-label" htmlFor="alert-price">
          Nivel de precio ({symbol.endsWith('=X') ? 'cotización' : 'USD'})
        </label>
        <div className="alert-price-row">
          <input
            id="alert-price"
            className="text-input"
            type="number"
            step="any"
            inputMode="decimal"
            value={priceInput}
            onChange={(event) => {
              setPriceInput(event.target.value);
              setError('');
            }}
            placeholder={currentPrice ? String(Number(currentPrice.toPrecision(8))) : '0.00'}
            autoFocus
          />
          {relative !== null ? (
            <span className={cn('alert-relative', relative >= 0 ? 'up-text' : 'down-text')}>{formatPercent(relative)}</span>
          ) : null}
        </div>
        {error ? <div className="field-error">{error}</div> : null}

        <div className="quick-prices">
          <button type="button" onClick={() => applyShortcut(-2)}>
            −2 %
          </button>
          <button type="button" onClick={() => applyShortcut(-1)}>
            −1 %
          </button>
          <button type="button" onClick={() => applyShortcut(0)}>
            Actual
          </button>
          <button type="button" onClick={() => applyShortcut(1)}>
            +1 %
          </button>
          <button type="button" onClick={() => applyShortcut(2)}>
            +2 %
          </button>
        </div>

        <div className="alert-condition-preview">
          <Bell size={15} />
          <span>
            Te avisaremos cuando <strong>{shortSymbol(symbol)}</strong>{' '}
            {condition === 'above' ? 'cotice en' : 'caiga hasta'} o {condition === 'above' ? 'por encima de' : 'por debajo de'}{' '}
            <strong>{valid ? formatPrice(parsed) : '—'}</strong>.
          </span>
        </div>

        <div className="notif-row">
          <div>
            <strong>Avisos del navegador</strong>
            <span>
              {permission === 'granted'
                ? 'Permiso concedido. Verás una notificación al activarse.'
                : permission === 'denied'
                  ? 'Permiso bloqueado. Las alertas aparecerán dentro de Pulso.'
                  : permission === 'unsupported'
                    ? 'Este navegador no permite notificaciones. Las alertas aparecerán dentro de Pulso.'
                    : 'Opcional: recibe una notificación del navegador al activarse.'}
            </span>
          </div>
          {permission === 'default' ? (
            <button type="button" className="btn ghost sm" onClick={requestPermission}>
              <BellRing size={13} /> Permitir
            </button>
          ) : permission === 'granted' ? (
            <span className="notif-ok">
              <Check size={14} /> Activado
            </span>
          ) : null}
        </div>

        <div className="form-note">
          <Info size={14} />
          <span>Las alertas se comprueban en este navegador mientras Pulso esté abierto. No se envían correos ni mensajes.</span>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={!valid}>
            <Bell size={14} /> Crear alerta
          </button>
        </div>
      </form>
    </Modal>
  );
}
