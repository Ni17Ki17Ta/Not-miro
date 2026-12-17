import { useEffect, useRef } from 'react';
import { UsersRound } from 'lucide-react';
import { useBoardStore } from '../store/board';

export function ParticipantsPanel() {
  const participants = useBoardStore((s) => s.participants);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (!menu.current?.open) return;
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menu.current.contains(e.target as Node)) {
        menu.current.open = false;
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  return <details ref={menu} className="participants">
    <summary title="Участники" aria-label={`Участники, включая вас, ${participants.length + 1}`}>
      <UsersRound size={18} />{participants.length + 1}
    </summary>
    <ul>
      <li><strong>{participants.length ? 'Вы' : 'Только вы'}</strong></li>
      {participants.map((person) => <li key={person.socketId}><i style={{ background: person.color }}/>{person.userName}</li>)}
    </ul>
  </details>;
}
