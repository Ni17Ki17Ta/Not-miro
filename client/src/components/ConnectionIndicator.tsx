import { useBoardStore } from '../store/board';
import type { ConnectionState } from '../types';

const LABELS: Record<ConnectionState, string> = {
  connected: 'Онлайн',
  disconnected: 'Офлайн',
  connecting: 'Подключение…',
  reconnecting: 'Переподключение…',
};

export function ConnectionIndicator() {
  const connection = useBoardStore((s) => s.connection);
  const label = LABELS[connection];
  return <div role="status" className={`online-state ${connection}`} title={label} aria-label={label}><span>{label}</span></div>;
}
