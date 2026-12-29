import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: string;
  children: ReactNode;
  width?: number;
  className?: string;
  headerRight?: ReactNode;
}

export default function Modal({ open, onClose, title, subtitle, children, width = 560, className = '', headerRight }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={`modal-card ${className}`} style={{ width: `min(${width}px, calc(100vw - 24px))` }} role="dialog" aria-modal="true">
        {title || headerRight ? (
          <div className="modal-head">
            <div className="modal-head-text">
              {title ? <div className="modal-title">{title}</div> : null}
              {subtitle ? <div className="modal-subtitle">{subtitle}</div> : null}
            </div>
            <div className="modal-head-right">
              {headerRight}
              <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
                <X size={18} />
              </button>
            </div>
          </div>
        ) : null}
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
