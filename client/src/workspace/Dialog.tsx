import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import './workspace.css';
import { useAnchoredPanel } from '../utils/overlayPosition';

export function Dialog({
  title,
  children,
  footer,
  onClose,
  busy = false,
  anchor,
  className = '',
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  busy?: boolean;
  anchor?: HTMLElement;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const target = useCallback(() => anchor?.getBoundingClientRect(), [anchor]);
  useAnchoredPanel(ref, anchor ? target : undefined, 'side');
  return (
    <dialog
      ref={ref}
      className={['workspace-dialog', anchor ? 'anchored-settings' : '', className]
        .filter(Boolean)
        .join(' ')}
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (!busy && event.target === ref.current) onClose();
      }}
    >
      <div className="ws-shell">
        <header>
          <h2>{title}</h2>
          <button disabled={busy} onClick={onClose} aria-label="Закрыть">
            <X size={20} />
          </button>
        </header>
        <div className="ws-scroll">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  );
}

export function Choice<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Record<T, string>;
  onChange: (choice: T) => void;
  label: string;
}) {
  return (
    <label className="ws-field">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {(Object.keys(options) as T[]).map((id) => (
          <option key={id} value={id}>
            {options[id]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="ws-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Range({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  onChange,
  unit = '%',
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}) {
  return (
    <label className="ws-field">
      <span>
        {label}{' '}
        <output>
          {unit === '%' ? Math.round(value * 100) : value}
          {unit}
        </output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function Numeric({
  label,
  value,
  onChange,
  min = 1,
  max = 10000,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <label className="ws-field">
      {label}
      <input
        type="number"
        key={value}
        min={min}
        max={max}
        defaultValue={value}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const val = e.target.valueAsNumber;
          const next = Number.isFinite(val) ? Math.min(max, Math.max(min, Math.round(val))) : value;
          e.target.value = String(next);
          onChange(next);
        }}
      />
    </label>
  );
}
