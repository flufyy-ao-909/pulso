import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { CornerDownLeft, Loader2, Search, SearchX, Star, X } from 'lucide-react';
import Modal from './Modal';
import { CATEGORY_LABELS, CATEGORY_ORDER, type Category, type SearchResult } from '../types';
import { cn, formatSymbol, shortSymbol, symbolHue, symbolInitials } from '../lib/format';

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (result: SearchResult) => void;
  watchlist: string[];
  onToggleWatchlist: (symbol: string) => void;
}

type Filter = 'all' | Category;

export default function SearchModal({ open, onClose, onSelect, watchlist, onToggleWatchlist }: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setFilter('all');
    setSelected(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const trimmed = query.trim();
    setLoading(true);
    const handle = window.setTimeout(
      async () => {
        try {
          const response = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal });
          if (!response.ok) throw new Error('search failed');
          const data = await response.json();
          if (controller.signal.aborted) return;
          setResults(Array.isArray(data.results) ? data.results : []);
          setSelected(0);
        } catch {
          if (!controller.signal.aborted) setResults((prev) => (trimmed ? prev : []));
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      },
      trimmed ? 220 : 0,
    );
    return () => {
      window.clearTimeout(handle);
      controller.abort();
    };
  }, [open, query]);

  const filtered = useMemo(
    () => (filter === 'all' ? results : results.filter((item) => item.category === filter)),
    [results, filter],
  );

  useEffect(() => {
    setSelected(0);
  }, [filter]);

  useEffect(() => {
    if (!open) return;
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [selected, open, filtered.length]);

  const choose = (item: SearchResult | undefined) => {
    if (!item) return;
    onSelect(item);
    onClose();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelected((index) => (filtered.length ? Math.min(filtered.length - 1, index + 1) : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(filtered[selected]);
    }
  };

  return (
    <Modal open={open} onClose={onClose} width={640} className="search-modal">
      <div className="search-input-wrap">
        <Search size={18} className="search-input-icon" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Ej.: AAPL, bitcoin, EURUSD, oro…"
          className="search-input"
          aria-label="Buscar símbolo o empresa"
          autoComplete="off"
          spellCheck={false}
        />
        {loading ? <Loader2 size={16} className="spin search-input-spin" /> : null}
        {query ? (
          <button type="button" className="icon-btn small" onClick={() => setQuery('')} aria-label="Limpiar búsqueda">
            <X size={15} />
          </button>
        ) : null}
      </div>

      <div className="filter-pills">
        <button type="button" className={cn('pill', filter === 'all' && 'active')} onClick={() => setFilter('all')}>
          Todos
        </button>
        {CATEGORY_ORDER.map((category) => (
          <button
            key={category}
            type="button"
            className={cn('pill', filter === category && 'active')}
            onClick={() => setFilter(category)}
          >
            {CATEGORY_LABELS[category]}
          </button>
        ))}
      </div>

      <div className="search-results" ref={listRef} role="listbox" aria-label="Resultados">
        {filtered.map((item, index) => {
          const hue = symbolHue(item.symbol);
          const inList = watchlist.includes(item.symbol);
          return (
            <div
              key={`${item.symbol}-${index}`}
              data-index={index}
              role="option"
              aria-selected={index === selected}
              className={cn('search-row', index === selected && 'selected')}
              onMouseEnter={() => setSelected(index)}
              onClick={() => choose(item)}
            >
              <span
                className="symbol-avatar sm"
                style={{ background: `linear-gradient(135deg, hsl(${hue} 68% 44%), hsl(${(hue + 48) % 360} 70% 30%))` }}
              >
                {symbolInitials(item.symbol)}
              </span>
              <div className="search-row-main">
                <div className="search-row-title">
                  <strong>{formatSymbol(item.symbol)}</strong>
                  <span className="search-row-name">{item.name}</span>
                </div>
                <div className="search-row-sub">
                  <span>{item.exchange}</span>
                  <span>·</span>
                  <span>{shortSymbol(item.symbol)}</span>
                </div>
              </div>
              <span className={`cat-badge cat-${item.category}`}>{CATEGORY_LABELS[item.category] ?? item.category}</span>
              <button
                type="button"
                className={cn('star-btn', inList && 'active')}
                title={inList ? 'Quitar de la lista' : 'Añadir a la lista'}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleWatchlist(item.symbol);
                }}
              >
                <Star size={15} fill={inList ? 'currentColor' : 'none'} />
              </button>
            </div>
          );
        })}

        {!filtered.length && !loading ? (
          <div className="search-empty">
            <SearchX size={26} />
            <strong>Sin resultados</strong>
            <span>
              {query.trim()
                ? `No encontramos activos para «${query.trim()}». Prueba con el ticker, por ejemplo AAPL o BTC.`
                : 'Elige otra categoría o escribe un ticker.'}
            </span>
          </div>
        ) : null}

        {!filtered.length && loading ? (
          <div className="search-empty">
            <Loader2 size={24} className="spin" />
            <span>Buscando activos…</span>
          </div>
        ) : null}
      </div>

      <div className="search-footer">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> navegar
        </span>
        <span>
          <kbd>
            <CornerDownLeft size={11} />
          </kbd>
          abrir
        </span>
        <span>
          <kbd>Esc</kbd> cerrar
        </span>
        <span className="search-footer-right">{filtered.length} resultados</span>
      </div>
    </Modal>
  );
}
