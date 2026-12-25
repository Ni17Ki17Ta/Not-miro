import { readPreference } from '../utils/preferences';
import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Heart,
  MapPin,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  Star,
  ThumbsDown,
  ThumbsUp,
  X,
  HelpCircle,
} from 'lucide-react';
import { api, getErrorMessage } from '../api/client';
import { getSocket } from '../socket/client';
import { useBoardStore } from '../store/board';
import { toast } from '../components/Toasts';
import { allows } from '../../../server/src/services/accessPolicy';
import {
  emptyCollaboration,
  reactions,
  type Collaboration,
} from '../../../server/src/services/collaborationState';
import type { Point } from '../utils/drawing';
import { fit, screen, world } from '../canvas/render';
import { bounds } from '../drawing/bounds';
import { state } from '../canvas/edit';

export type ActivityPanel = 'comments' | 'note' | 'timer' | null;
type Reaction = (typeof reactions)[number];
const reactionIcons = [ThumbsUp, Heart, Star, null, ThumbsDown, HelpCircle, Check, X];
const reactionLabels = ['Нравится', 'Сердце', 'Звезда', '+1', 'Не нравится', 'Вопрос', 'Да', 'Нет'];
export function ReactionPicker({ send }: { send: (icon: Reaction) => void }) {
  return (
    <div className="reaction-picker">
      {reactions.map((icon, i) => {
        const Icon = reactionIcons[i];
        return (
          <button
            key={icon}
            type="button"
            aria-label={reactionLabels[i]}
            title={reactionLabels[i]}
            onClick={() => send(icon)}
          >
            {Icon ? <Icon size={20} /> : <strong>+1</strong>}
          </button>
        );
      })}
    </div>
  );
}

export function Activity({
  boardId,
  invite,
  userId,
  panel,
  showPanel,
  pointer,
  commentTarget,
  resetTarget,
  onNote,
}: {
  boardId: string;
  invite?: string;
  userId: string;
  panel: ActivityPanel;
  showPanel: (panel: ActivityPanel) => void;
  pointer: React.RefObject<Point | null>;
  commentTarget?: string;
  resetTarget: () => void;
  onNote: (text: string) => void;
}) {
  const [data, setData] = useState<Collaboration>(emptyCollaboration),
    [draft, setDraft] = useState(''),
    [note, setNote] = useState('');
  const [now, setNow] = useState(Date.now),
    [seconds, setSeconds] = useState(300),
    [error, setError] = useState('');
  const [composer, setComposer] = useState(false),
    [pin, setPin] = useState(false),
    [filter, setFilter] = useState('open'),
    [reply, setReply] = useState('');
  const [sparkles, setSparkles] = useState<{ id: string; icon: Reaction; x: number; y: number }[]>(
    []
  );
  const [pinned, setPinned] = useState(
    () => readPreference('vinee:note-pin:' + userId) === '1'
  );
  const role = useBoardStore((s) => s.role),
    rules = useBoardStore((s) => s.permissions),
    view = useBoardStore((s) => s.viewport),
    elements = useBoardStore((s) => s.elements);
  const noteDirty = useRef(false),
    audio = useRef<AudioContext>(),
    timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const soundAt = useRef<number | null>(null);
  const url = '/workspace/' + boardId + '/activity',
    params = { invite };
  const sync = (activity: Collaboration) => {
    setData(activity);
    onNote(activity.note);
    if (!noteDirty.current) setNote(activity.note);
    setNow(Date.now());
  };
  useEffect(() => {
    let active = true;
    const socket = getSocket();
    const update = () =>
      void api
        .get<Collaboration>(url, { params })
        .then((r) => {
          if (active) sync(r.data);
        })
        .catch(() => {});
    const react = (event: { icon: Reaction; x: number; y: number }) => {
      const id = crypto.randomUUID();
      setSparkles((all) => [...all.slice(-24), { ...event, id }]);
      timers.current.push(
        setTimeout(() => setSparkles((all) => all.filter((e) => e.id !== id)), 1400)
      );
    };
    socket.on('board-activity', update);
    socket.on('board-reaction', react);
    socket.on('board-access-changed', update);
    socket.on('connect', update);
    update();
    if (pinned) showPanel('note');
    return () => {
      active = false;
      socket.off('board-activity', update);
      socket.off('board-reaction', react);
      socket.off('board-access-changed', update);
      socket.off('connect', update);
      timers.current.forEach(clearTimeout);
    };
  }, [boardId, invite]);
  useEffect(() => {
    if (commentTarget) {
      setComposer(true);
      setPin(false);
    }
  }, [commentTarget]);
  const remaining = Math.max(
    0,
    Math.ceil((data.timer.endsAt === null ? data.timer.remaining : data.timer.endsAt - now) / 1000)
  );
  useEffect(() => {
    if (data.timer.endsAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [data.timer.endsAt]);
  useEffect(() => {
    const at = data.timer.endsAt;
    if (!at || remaining || soundAt.current === at || now - at > 1600) return;
    soundAt.current = at;
    toast.success('Время вышло');
    if (audio.current?.state === 'running') {
      const tone = audio.current.createOscillator(),
        gain = audio.current.createGain();
      tone.frequency.value = 720;
      gain.gain.value = 0.12;
      tone.connect(gain);
      gain.connect(audio.current.destination);
      tone.start();
      tone.stop(audio.current.currentTime + 0.25);
    }
  }, [now, data.timer.endsAt, remaining]);
  const send = async (change: unknown) => {
    setError('');
    try {
      const response = await api.post<Collaboration>(url, change, { params });
      sync(response.data);
      return true;
    } catch (e) {
      setError(getErrorMessage(e));
      return false;
    }
  };
  const time = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
  function jump(thread: Collaboration['threads'][number]) {
    const el = thread.elementId ? state().elements.get(thread.elementId) : null;
    const p = thread.point;
    if (el) {
      state().setViewport(fit(bounds(el)));
      state().setSelected(el.id);
    } else if (p)
      state().setViewport((v) => ({
        scale: v.scale,
        x: innerWidth / 2 - p.x * v.scale,
        y: innerHeight / 2 - p.y * v.scale,
      }));
  }
  const noteTemplates: Record<string, string> = {
    'Список задач': 'Список задач\n\n- [ ] Первая задача\n- [ ] Следующая задача',
    'План встречи': 'План встречи\n\nЦель\n\nПовестка\n1. \n2. \n\nРешения',
    'Обзор проекта': 'Обзор проекта\n\nЦель\n\nСроки\n\nКоманда\n\nРиски',
    'Заметки с воркшопа': 'Заметки с воркшопа\n\nИдеи\n\nВыводы\n\nСледующие шаги',
    'Описание доски': 'Описание доски\n\nНазначение\n\nКак пользоваться',
  };
  const canComment = allows(role, 'commenter'),
    canNote = allows(role, 'editor'),
    canTimer = allows(role, rules.timer);
  return (
    <>
      {data.threads
        .filter((t) => !t.resolved)
        .map((thread) => {
          const el = thread.elementId ? elements.get(thread.elementId) : undefined;
          const box = el ? bounds(el) : undefined;
          const target = box ? { x: box.x + box.width, y: box.y } : thread.point;
          if (!target) return null;
          const p = screen(target, view);
          return (
            <button
              key={thread.id}
              className="comment-pin"
              style={{ left: p.x, top: p.y }}
              aria-label="Открыть комментарий на холсте"
              title={thread.messages[0]?.text.slice(0, 120)}
              onClick={() => {
                setFilter('open');
                showPanel('comments');
                requestAnimationFrame(() =>
                  document
                    .getElementById('thread-' + thread.id)
                    ?.scrollIntoView({ block: 'nearest' })
                );
              }}
            >
              <MessageSquare size={15} />
            </button>
          );
        })}
      {sparkles.map((r) => {
        const p = screen(r, view),
          Icon = reactionIcons[reactions.indexOf(r.icon)];
        return (
          <div
            aria-label={reactionLabels[reactions.indexOf(r.icon)]}
            key={r.id}
            className="board-reaction"
            style={{ left: p.x, top: p.y }}
          >
            {Icon ? <Icon size={26} /> : <b>+1</b>}
          </div>
        );
      })}
      {data.timer.endsAt !== null && panel !== 'timer' && (
        <button className="timer-badge btn-secondary" onClick={() => showPanel('timer')}>
          <Clock size={16} /> {time}
        </button>
      )}
      {panel && (
        <aside className="activity-panel">
          <header>
            <h2>
              {panel === 'comments' ? 'Комментарии' : panel === 'note' ? 'Заметка' : 'Таймер'}
            </h2>
            {panel === 'comments' && (
              <button
                className="icon-btn"
                aria-label="Добавить комментарий"
                disabled={!canComment}
                onClick={() => setComposer(true)}
              >
                <Plus size={18} />
              </button>
            )}
            {panel === 'note' && (
              <button
                className="icon-btn"
                aria-label={pinned ? 'Открепить заметку' : 'Закрепить заметку'}
                onClick={() => {
                  localStorage.setItem('vinee:note-pin:' + userId, pinned ? '0' : '1');
                  setPinned(!pinned);
                }}
              >
                {pinned ? <PinOff size={17} /> : <Pin size={17} />}
              </button>
            )}
            <button
              className="icon-btn"
              aria-label="Закрыть панель"
              onClick={() => showPanel(null)}
            >
              <X size={18} />
            </button>
          </header>
          {error && (
            <p className="ws-error" role="alert">
              {error}
            </p>
          )}
          {panel === 'comments' && (
            <>
              <label className="ws-field">
                Фильтр
                <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                  <option value="open">Открытые</option>
                  <option value="resolved">Решённые</option>
                  <option value="all">Все</option>
                </select>
              </label>
              {!data.threads.length && !composer && (
                <button
                  className="btn-secondary"
                  disabled={!canComment}
                  onClick={() => setComposer(true)}
                >
                  Добавить комментарий
                </button>
              )}
              {composer && canComment && (
                <form
                  className="comment-composer"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const p = pointer.current;
                    if (
                      await send({
                        type: 'comment',
                        text: draft,
                        elementId: commentTarget,
                        point: pin && p ? world(p, state().viewport) : undefined,
                      })
                    ) {
                      setDraft('');
                      setComposer(false);
                      resetTarget();
                      setPin(false);
                    }
                  }}
                >
                  <textarea
                    aria-label="Комментарий"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={5000}
                    required
                    placeholder={commentTarget ? 'Комментарий к объекту' : 'Комментарий к доске'}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={pin}
                      onChange={(e) => setPin(e.target.checked)}
                    />{' '}
                    Привязать к последней точке на холсте
                  </label>
                  <div className="widget-row">
                    <button className="btn-primary">Отправить</button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        setComposer(false);
                        resetTarget();
                      }}
                    >
                      Отмена
                    </button>
                  </div>
                </form>
              )}
              {data.threads
                .filter((t) => filter === 'all' || t.resolved === (filter === 'resolved'))
                .map((thread) => (
                  <article className="comment-thread" id={'thread-' + thread.id} key={thread.id}>
                    {thread.messages.map((m) => (
                      <div key={m.id}>
                        <strong>{m.name}</strong>{' '}
                        <time>
                          {new Date(m.createdAt).toLocaleString('ru-RU', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </time>
                        <p>{m.text}</p>
                      </div>
                    ))}
                    <div className="widget-row">
                      {(thread.point || thread.elementId) && (
                        <button className="btn-secondary" onClick={() => jump(thread)}>
                          <MapPin size={15} />
                          Перейти
                        </button>
                      )}
                      {(allows(role, 'editor') || thread.messages[0]?.userId === userId) && (
                        <button
                          className="btn-secondary"
                          onClick={() =>
                            void send({
                              type: 'resolve',
                              threadId: thread.id,
                              resolved: !thread.resolved,
                            })
                          }
                        >
                          {thread.resolved ? 'Открыть' : 'Решено'}
                        </button>
                      )}
                      {canComment && !thread.resolved && (
                        <button
                          className="btn-secondary"
                          onClick={() => setReply(reply === thread.id ? '' : thread.id)}
                        >
                          Ответить
                        </button>
                      )}
                    </div>
                    {reply === thread.id && (
                      <form
                        className="comment-composer"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const form = new FormData(e.currentTarget);
                          if (
                            await send({
                              type: 'reply',
                              threadId: thread.id,
                              text: form.get('reply'),
                            })
                          )
                            setReply('');
                        }}
                      >
                        <textarea aria-label="Ответ" name="reply" required maxLength={5000} />
                        <button className="btn-primary">Отправить ответ</button>
                      </form>
                    )}
                  </article>
                ))}
            </>
          )}
          {panel === 'note' && (
            <>
              {canNote && (!note || note === '/') && (
                <>
                  <p>Введите “/” для команд</p>
                  <div className="note-templates">
                    {Object.keys(noteTemplates).map((n) => (
                      <button
                        key={n}
                        className="btn-secondary"
                        onClick={() => {
                          noteDirty.current = true;
                          setNote(noteTemplates[n]);
                        }}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <textarea
                aria-label="Заметка доски"
                rows={12}
                readOnly={!canNote}
                value={note}
                maxLength={50000}
                onChange={(e) => {
                  noteDirty.current = true;
                  setNote(e.target.value);
                }}
              />
              {canNote && (
                <button
                  className="btn-primary"
                  disabled={note === data.note}
                  onClick={async () => {
                    if (await send({ type: 'note', text: note })) noteDirty.current = false;
                  }}
                >
                  Сохранить заметку
                </button>
              )}
            </>
          )}
          {panel === 'timer' && (
            <>
              <output className="shared-timer">{time}</output>
              <label className="ws-field">
                Длительность, сек
                <input
                  type="number"
                  min={1}
                  max={21600}
                  value={seconds}
                  onChange={(e) => setSeconds(Number(e.target.value))}
                  disabled={!canTimer}
                />
              </label>
              <div className="widget-row">
                {(['start', 'pause', 'resume', 'reset'] as const).map((action, i) => (
                  <button
                    className="btn-secondary"
                    key={action}
                    disabled={
                      !canTimer ||
                      (action === 'start' && (seconds < 1 || seconds > 21600)) ||
                      (action === 'pause' && data.timer.endsAt === null) ||
                      (action === 'resume' && (data.timer.endsAt !== null || !data.timer.remaining))
                    }
                    onClick={() => {
                      try {
                        audio.current ??= new AudioContext();
                        void audio.current.resume();
                      } catch {}
                      void send({
                        type: 'timer',
                        action,
                        ...(action === 'start' ? { seconds } : {}),
                      });
                    }}
                  >
                    {['Старт', 'Пауза', 'Продолжить', 'Сброс'][i]}
                  </button>
                ))}
              </div>
            </>
          )}
        </aside>
      )}
    </>
  );
}
export function activityReaction(icon: Reaction, point: Point | null) {
  const at = world(point ?? { x: innerWidth / 2, y: innerHeight / 2 }, state().viewport);
  getSocket().emit('board-reaction', { icon, ...at });
}
