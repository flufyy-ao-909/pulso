export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function priceDecimals(value: number): number {
  const abs = Math.abs(value);
  if (!Number.isFinite(abs)) return 2;
  if (abs >= 1000) return 2;
  if (abs >= 100) return 2;
  if (abs >= 1) return 4;
  if (abs >= 0.01) return 5;
  if (abs >= 0.0001) return 6;
  return 8;
}

export function formatPrice(value: number | null | undefined, decimals?: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const digits = decimals ?? priceDecimals(value);
  return value.toLocaleString('es-ES', {
    minimumFractionDigits: Math.min(digits, 2),
    maximumFractionDigits: digits,
  });
}

export function formatSigned(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const safe = Math.abs(value) < 0.5 * 10 ** -decimals ? 0 : value;
  const sign = safe > 0 ? '+' : safe < 0 ? '−' : '';
  return `${sign}${formatPrice(Math.abs(safe), decimals)}`;
}

export function formatPercent(value: number | null | undefined, withSign = true): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const safe = Math.abs(value) < 0.005 ? 0 : value;
  const sign = withSign && safe > 0 ? '+' : safe < 0 ? '−' : '';
  const formatted = Math.abs(safe).toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${formatted} %`;
}

export function formatCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  try {
    return new Intl.NumberFormat('es-ES', {
      notation: 'compact',
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    if (Math.abs(value) >= 1e12) return `${(value / 1e12).toFixed(2)} B`;
    if (Math.abs(value) >= 1e9) return `${(value / 1e9).toFixed(2)} B`;
    if (Math.abs(value) >= 1e6) return `${(value / 1e6).toFixed(2)} M`;
    if (Math.abs(value) >= 1e3) return `${(value / 1e3).toFixed(1)} K`;
    return String(Math.round(value));
  }
}

export function formatSymbol(symbol: string): string {
  if (/USDT$/.test(symbol)) return `${symbol.replace(/USDT$/, '')}/USDT`;
  if (/=X$/.test(symbol)) {
    const pair = symbol.replace(/=X$/, '');
    return pair.length === 6 ? `${pair.slice(0, 3)}/${pair.slice(3)}` : pair;
  }
  if (/=F$/.test(symbol)) return symbol.replace(/=F$/, '');
  return symbol;
}

export function shortSymbol(symbol: string): string {
  if (/USDT$/.test(symbol)) return symbol.replace(/USDT$/, '');
  if (/=X$/.test(symbol)) {
    const pair = symbol.replace(/=X$/, '');
    return pair.length === 6 ? `${pair.slice(0, 3)}/${pair.slice(3)}` : pair;
  }
  if (/=F$/.test(symbol)) return symbol.replace(/=F$/, '');
  return symbol.replace(/^\^/, '');
}

export function symbolInitials(symbol: string): string {
  const clean = symbol
    .replace(/^\^/, '')
    .replace(/=X$/, '')
    .replace(/=F$/, '')
    .replace(/USDT$/, '')
    .replace(/-USD$/, '');
  if (clean.length <= 4) return clean.slice(0, 4).toUpperCase();
  return clean.slice(0, 3).toUpperCase();
}

export function symbolHue(symbol: string): number {
  let hash = 0;
  for (let i = 0; i < symbol.length; i += 1) {
    hash = (hash * 31 + symbol.charCodeAt(i)) % 360;
  }
  return hash;
}

export function formatDateUTC(timeSeconds: number, withTime = false): string {
  const date = new Date(timeSeconds * 1000);
  const day = date.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  if (!withTime) return day;
  const clock = date.toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });
  return `${day} · ${clock} UTC`;
}

export function formatAxisTime(timeSeconds: number, intraday: boolean): string {
  const date = new Date(timeSeconds * 1000);
  if (intraday) {
    return date.toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'UTC',
    });
  }
  return date.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  });
}

export function formatRelativeTime(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  const diff = Math.max(0, Date.now() - time);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'ahora mismo';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `hace ${days} d`;
  return new Date(time).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
}

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function colorWithAlpha(hex: string, alpha: number): string {
  if (!hex.startsWith('#') || (hex.length !== 7 && hex.length !== 4)) return hex;
  const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
  const r = parseInt(full.slice(1, 3), 16);
  const g = parseInt(full.slice(3, 5), 16);
  const b = parseInt(full.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
