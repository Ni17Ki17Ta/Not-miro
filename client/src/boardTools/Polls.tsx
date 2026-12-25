import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { LocateFixed, Plus, X } from 'lucide-react';
import { allows } from '../../../server/src/services/accessPolicy';
import type { Poll, PollAction } from '../../../server/src/services/pollSchema';
import { api, getErrorMessage } from '../api/client';
import { getSocket } from '../socket/client';
import { useBoardStore } from '../store/board';
import { objectLabel, visibleObjects } from './search';

type Choice = { key: string; label: string; elementId: string };
const choice = (): Choice => ({ key: crypto.randomUUID(), label: '', elementId: '' });

export function Polls({
  boardId,
  invite,
  userId,
  onClose,
  onLocate,
}: {
  boardId: string;
  invite?: string;
  userId: string;
  onClose: () => void;
  onLocate: (id: string) => void;
}) {
  const ready = useBoardStore((s) => s.ready);
  const connection = useBoardStore((s) => s.connection);
  const role = useBoardStore((s) => s.role);
  const rules = useBoardStore((s) => s.permissions);
  const elements = useBoardStore((s) => s.elements);
  const visible = useMemo(() => visibleObjects(elements), [elements]);
  const [polls, setPolls] = useState<Poll[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, showForm] = useState(false);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(() => [choice(), choice()]);
  const [chosen, setChosen] = useState('');
  const requestId = useRef(crypto.randomUUID());
  const reload = useRef<() => void>(() => {});
  const endpoint = '/workspace/' + boardId + '/polls';
  const active = polls?.find((poll) => !poll.endedAt);
  const history = polls?.filter((poll) => poll.endedAt) ?? [];
  const canManage = allows(role, rules.managePolls);
  const canEnd = active && canManage && (role === 'owner' || active.creatorId === userId);

  useEffect(() => {
    setChosen(active?.myVote ?? '');
  }, [active?.id, active?.myVote]);

  useEffect(() => {
    if (!ready || connection !== 'connected') return;
    let controller: AbortController | undefined;
    const fetchPolls = () => {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      void api.get<Poll[]>(endpoint, { params: { invite }, signal: current.signal }).then(
        ({ data }) => {
          if (!current.signal.aborted) setPolls(data);
        },
        (error) => {
          if (!current.signal.aborted) setError(getErrorMessage(error));
        },
      );
    };
    reload.current = fetchPolls;
    const socket = getSocket();
    const updated = (event: { boardId: string }) => {
      if (event.boardId === boardId) fetchPolls();
    };
    socket.on('board-polls', updated);
    fetchPolls();
    return () => {
      socket.off('board-polls', updated);
      controller?.abort();
      reload.current = () => {};
    };
  }, [boardId, endpoint, invite, ready, connection]);

  async function send(action: PollAction) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.post(endpoint, action, { params: { invite } });
      if (action.type === 'start') {
        showForm(false);
        setQuestion('');
        setOptions([choice(), choice()]);
        requestId.current = crypto.randomUUID();
      }
    } catch (error) {
      setError(getErrorMessage(error));
    } finally {
      reload.current();
      setBusy(false);
    }
  }

  const start = (event: FormEvent) => {
    event.preventDefault();
    void send({
      type: 'start',
      id: requestId.current,
      question,
      options: options.map(({ label, elementId }) => ({
        label,
        ...(elementId && { elementId }),
      })),
    });
  };
  const link = (elementId: string | undefined) =>
    elementId &&
    visible.some(({ id }) => id === elementId) && (
      <button
        className="icon-btn"
        type="button"
        aria-label="Перейти к объекту"
        title="Перейти к объекту"
        onClick={() => onLocate(elementId)}
      >
        <LocateFixed size={17} />
      </button>
    );
  const changeOption = (key: string, patch: Partial<Choice>) =>
    setOptions((all) =>
      all.map((option) => (option.key === key ? { ...option, ...patch } : option)),
    );

  return (
    <section
      className="board-panel board-polls"
      aria-label="Голосование"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="board-panel-heading">
        <h2>Голосование</h2>
        <button className="icon-btn" aria-label="Закрыть голосование" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!polls && !error && <p role="status">Загрузка голосований…</p>}
      {polls && !active && !form && (
        <div className="poll-actions">
          <p>Нет активного голосования</p>
          {canManage && (
            <button className="btn-primary" onClick={() => showForm(true)}>
              Создать голосование
            </button>
          )}
        </div>
      )}
      {!active && form && canManage && (
        <form className="poll-form" onSubmit={start}>
          <label>
            Вопрос
            <input
              autoFocus
              required
              maxLength={300}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
          {options.map((option, i) => (
            <div className="poll-draft-option" key={option.key}>
              <input
                aria-label={'Вариант ' + (i + 1)}
                placeholder={'Вариант ' + (i + 1)}
                required
                maxLength={200}
                value={option.label}
                onChange={(e) => changeOption(option.key, { label: e.target.value })}
              />
              {options.length > 2 && (
                <button
                  className="icon-btn"
                  type="button"
                  aria-label={'Удалить вариант ' + (i + 1)}
                  onClick={() => setOptions((all) => all.filter((item) => item.key !== option.key))}
                >
                  <X size={16} />
                </button>
              )}
              <select
                aria-label={'Объект для варианта ' + (i + 1)}
                value={option.elementId}
                onChange={(e) => {
                  const element = elements.get(e.target.value);
                  changeOption(option.key, {
                    elementId: e.target.value,
                    label: option.label.trim() || (element ? objectLabel(element) : ''),
                  });
                }}
              >
                <option value="">Без привязки к объекту</option>
                {visible.map((el) => (
                  <option key={el.id} value={el.id}>
                    {objectLabel(el)}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <button
            className="btn-secondary"
            type="button"
            disabled={options.length >= 12}
            onClick={() => setOptions((all) => [...all, choice()])}
          >
            <Plus size={16} /> Добавить вариант
          </button>
          <div className="poll-actions">
            <button type="button" className="btn-secondary" onClick={() => showForm(false)}>
              Отмена
            </button>
            <button className="btn-primary" disabled={busy || !ready}>
              Запустить голосование
            </button>
          </div>
        </form>
      )}
      {active && (
        <form
          className="poll-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (chosen) void send({ type: 'vote', id: active.id, optionId: chosen });
          }}
        >
          <h3>{active.question}</h3>
          {active.options.map((option) => (
            <div className="poll-choice" key={option.id}>
              <label>
                <input
                  type="radio"
                  name={'poll-' + active.id}
                  value={option.id}
                  disabled={!allows(role, rules.vote) || busy}
                  checked={chosen === option.id}
                  onChange={() => setChosen(option.id)}
                />
                <span>{option.label}</span>
              </label>
              {link(option.elementId)}
            </div>
          ))}
          {active.myVote && <p role="status">Ваш голос учтён. Выбор можно изменить.</p>}
          <div className="poll-actions">
            {allows(role, rules.vote) && (
              <button
                className="btn-primary"
                disabled={busy || !ready || !chosen || chosen === active.myVote}
              >
                {active.myVote ? 'Изменить голос' : 'Подтвердить голос'}
              </button>
            )}
            {canEnd && (
              <button
                className="btn-secondary"
                type="button"
                disabled={busy || !ready}
                onClick={() => void send({ type: 'end', id: active.id })}
              >
                Завершить голосование
              </button>
            )}
          </div>
        </form>
      )}
      {!!history.length && <h3>История голосований</h3>}
      {history.map((poll, i) => (
        <details key={poll.id} open={i === 0 || undefined}>
          <summary>{poll.question}</summary>
          <p>Всего проголосовало {poll.results?.total ?? 0}</p>
          {poll.options.map((option) => {
            const count = poll.results?.counts[option.id] ?? 0;
            const share = poll.results?.total
              ? Math.round((count * 1000) / poll.results.total) / 10
              : 0;
            return (
              <div key={option.id} className="poll-result">
                <div>
                  <span>{option.label}</span>
                  <strong>
                    {count} · {share.toLocaleString('ru-RU')}%
                  </strong>
                  {link(option.elementId)}
                </div>
                <progress max={100} value={share} aria-label={option.label} />
              </div>
            );
          })}
        </details>
      ))}
    </section>
  );
}
