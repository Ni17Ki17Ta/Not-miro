import { useSelectionPanel } from '../canvas/useSelectionPanel';
import { bounds } from '../drawing';
import { diceMotionDuration } from './dice';
import { diceDuration, wheelDuration } from '../../../server/src/socket/gameTiming';
import { getSocket } from '../socket/client';
import { allows } from '../../../server/src/services/accessPolicy';
import { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  FileDown,
  Lock,
  Unlock,
  MoreHorizontal,
  Plus,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type { Widget } from '../../../server/src/socket/widgetSchema';
import { icons } from '../../../server/src/socket/widgetSchema';
import type { BoardElement } from '../types';
import { Dialog } from '../workspace/Dialog';
import { useBoardStore } from '../store/board';
import { screen, fit } from '../canvas/render';
import { editable, state, type Commit } from '../canvas/edit';
import { formats } from './model';
import { createWidget, toolNames } from './catalog';
import { iconPaths } from './paint';
import { toast } from '../components/Toasts';

export function secureEmbed(input: string) {
  const value = input.trim();
  const url = value.startsWith('<')
    ? new DOMParser()
        .parseFromString(value, 'text/html')
        .querySelector('iframe')
        ?.getAttribute('src')
    : value;
  if (!url) return '';
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password)
    throw new Error('Вставьте HTTPS-адрес без логина и пароля');
  return parsed.href;
}
function asDate(value: string) {
  return value && Number.isFinite(Date.parse(value)) ? value : '';
}

export function WidgetEditor({
  element,
  userId,
  commit,
  onClose,
}: {
  element: BoardElement;
  userId: string;
  commit: Commit;
  onClose: () => void;
}) {
  const [widget, setWidget] = useState(element.widget!);
  const items = useBoardStore((s) => s.elements);
  const [error, setError] = useState('');
  const [embed, setEmbed] = useState(widget.kind === 'embed' ? widget.url : '');
  const canEdit = editable(element, userId) && !element.locked;
  const patch = (data: Partial<Widget>) => setWidget((w) => ({ ...w, ...data }) as Widget);
  const rename =
    'title' in widget ? (
      <label className="ws-field">
        Название
        <input
          value={widget.title}
          maxLength={200}
          onChange={(e) => patch({ title: e.target.value })}
        />
      </label>
    ) : null;
  const body = (label: string, value: string, set: (next: string) => void, rows = 7) => (
    <label className="ws-field">
      {label}
      <textarea value={value} rows={rows} maxLength={20000} onChange={(e) => set(e.target.value)} />
    </label>
  );
  const save = () => {
    try {
      const data = widget.kind === 'embed' ? { ...widget, url: secureEmbed(embed) } : widget;
      if (data.kind === 'wheel' && data.choices.length < 2)
        throw new Error('Добавьте минимум два варианта');
      if (
        data.kind === 'kanban' &&
        (!data.columns.length || new Set(data.columns).size !== data.columns.length)
      )
        throw new Error('Укажите уникальные названия колонок');
      if (
        data.kind === 'timeline' &&
        data.events.some((event) => event.end && event.start > event.end)
      )
        throw new Error('Дата окончания предшествует началу');
      if (commit({ update: [{ ...element, widget: data }] })) onClose();
      else if (JSON.stringify(data) === JSON.stringify(element.widget)) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Проверьте параметры');
    }
  };
  const title =
    widget.kind in toolNames
      ? toolNames[widget.kind as keyof typeof toolNames]
      : widget.kind === 'frame'
        ? 'Фрейм'
        : 'Файл';
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Закрыть
          </button>
          {canEdit && (
            <button className="btn-primary" onClick={save}>
              Сохранить
            </button>
          )}
        </>
      }
    >
      <fieldset className="widget-fields" disabled={!canEdit}>
        {rename}
        {widget.kind === 'document' && (
          <>
            <div className="widget-row">
              {[
                ['Заголовок', '# Заголовок'],
                ['Список', '- Пункт'],
                ['Чек-лист', '- [ ] Задача'],
              ].map(([label, pattern]) => (
                <button
                  key={label}
                  className="btn-secondary"
                  onClick={() => patch({ body: widget.body + '\n' + pattern })}
                >
                  {label}
                </button>
              ))}
            </div>
            {body('Текст документа', widget.body, (value) => patch({ body: value }))}
          </>
        )}
        {widget.kind === 'mind' && (
          <div className="widget-row">
            <button
              className="btn-secondary"
              onClick={() => {
                const child = createWidget('mind', userId, commit, {
                  title: 'Новая ветвь',
                  parent: element.id,
                });
                if (child)
                  commit({
                    update: [
                      {
                        ...child,
                        x: element.x + (element.width ?? 190) + 80,
                        y:
                          element.y +
                          70 *
                            [...items.values()].filter(
                              (e) => e.widget?.kind === 'mind' && e.widget.parent === element.id
                            ).length,
                      },
                    ],
                  });
                onClose();
              }}
            >
              <Plus size={16} /> Дочерняя ветвь
            </button>
            {widget.parent && (
              <button className="btn-secondary" onClick={() => patch({ parent: undefined })}>
                Отсоединить ветвь
              </button>
            )}
          </div>
        )}
        {widget.kind === 'task' && (
          <>
            {body('Описание', widget.body, (value) => patch({ body: value }), 4)}
            <label className="ws-field">
              Статус
              <input
                value={widget.status}
                maxLength={200}
                onChange={(e) => patch({ status: e.target.value })}
              />
            </label>
            <label className="ws-field">
              Исполнитель
              <input
                value={widget.assignee}
                maxLength={200}
                onChange={(e) => patch({ assignee: e.target.value })}
              />
            </label>
            <label className="ws-field">
              Срок
              <input
                type="date"
                value={widget.due}
                onChange={(e) => patch({ due: e.target.value })}
              />
            </label>
          </>
        )}
        {widget.kind === 'kanban' && (
          <>
            {body(
              'Колонки, по одной на строку',
              widget.columns.join('\n'),
              (v) => patch({ columns: v.split('\n').slice(0, 8) }),
              4
            )}
            <button
              className="btn-secondary"
              onClick={() => {
                const task = createWidget('task', userId, commit, {
                  kanban: element.id,
                  status: widget.columns[0],
                });
                if (task)
                  commit({
                    update: [
                      {
                        ...task,
                        x: element.x + 8,
                        y: element.y + 68,
                        width: Math.max(100, (element.width ?? 720) / widget.columns.length - 16),
                        height: 142,
                      },
                    ],
                  });
                onClose();
              }}
            >
              Добавить карточку
            </button>
          </>
        )}
        {widget.kind === 'timeline' && (
          <>
            {widget.events.map((event, index) => (
              <div className="timeline-edit" key={event.id}>
                <select
                  aria-label="Тип события"
                  value={event.type}
                  onChange={(e) =>
                    patch({
                      events: widget.events.map((v, i) =>
                        i === index ? { ...v, type: e.target.value as typeof event.type } : v
                      ),
                    })
                  }
                >
                  <option value="event">Событие</option>
                  <option value="milestone">Веха</option>
                  <option value="task">Задача</option>
                </select>
                {(['title', 'start', 'end'] as const).map((field, i) => (
                  <input
                    key={field}
                    type={field === 'title' ? 'text' : 'date'}
                    aria-label={['Название', 'Начало', 'Окончание'][i]}
                    value={event[field]}
                    maxLength={200}
                    onChange={(e) =>
                      patch({
                        events: widget.events.map((v, j) =>
                          j === index
                            ? {
                                ...v,
                                [field]:
                                  field === 'title' ? e.target.value : asDate(e.target.value),
                              }
                            : v
                        ),
                      })
                    }
                  />
                ))}
                <button
                  className="icon-btn"
                  aria-label="Удалить событие"
                  onClick={() => patch({ events: widget.events.filter((v) => v.id !== event.id) })}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <button
              className="btn-secondary"
              disabled={widget.events.length >= 80}
              onClick={() =>
                patch({
                  events: [
                    ...widget.events,
                    {
                      id: crypto.randomUUID(),
                      title: 'Новое событие',
                      start: new Date().toISOString().slice(0, 10),
                      end: '',
                      type: 'event',
                    },
                  ],
                })
              }
            >
              Добавить событие
            </button>
          </>
        )}
        {widget.kind === 'table' && (
          <>
            <div className="widget-table">
              <table>
                <tbody>
                  {widget.cells.map((row, i) => (
                    <tr key={i}>
                      {row.map((cell, j) => (
                        <td key={j}>
                          <input
                            aria-label={`Ячейка ${i + 1}, ${j + 1}`}
                            value={cell}
                            maxLength={500}
                            onChange={(e) =>
                              patch({
                                cells: widget.cells.map((r, a) =>
                                  a === i ? r.map((v, b) => (b === j ? e.target.value : v)) : r
                                ),
                              })
                            }
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="widget-row">
              <button
                className="btn-secondary"
                disabled={widget.cells.length >= 30}
                onClick={() => patch({ cells: [...widget.cells, widget.cells[0].map(() => '')] })}
              >
                + Строка
              </button>
              <button
                className="btn-secondary"
                disabled={widget.cells.length <= 1}
                onClick={() => patch({ cells: widget.cells.slice(0, -1) })}
              >
                − Строка
              </button>
              <button
                className="btn-secondary"
                disabled={widget.cells[0].length >= 20}
                onClick={() => patch({ cells: widget.cells.map((row) => [...row, '']) })}
              >
                + Столбец
              </button>
              <button
                className="btn-secondary"
                disabled={widget.cells[0].length <= 1}
                onClick={() => patch({ cells: widget.cells.map((row) => row.slice(0, -1)) })}
              >
                − Столбец
              </button>
            </div>
          </>
        )}
        {widget.kind === 'code' && (
          <>
            <label className="ws-field">
              Язык
              <select
                value={widget.language}
                onChange={(e) => patch({ language: e.target.value as typeof widget.language })}
              >
                {['text', 'javascript', 'typescript', 'python', 'html', 'css', 'json', 'sql'].map(
                  (language) => (
                    <option key={language}>{language}</option>
                  )
                )}
              </select>
            </label>
            {body('Код', widget.body, (v) => patch({ body: v }))}
            <button
              className="btn-secondary"
              onClick={() =>
                void navigator.clipboard
                  .writeText(widget.body)
                  .then(() => toast.success('Код скопирован'))
                  .catch(() => toast.error('Буфер обмена недоступен'))
              }
            >
              <Copy size={16} /> Копировать код
            </button>
          </>
        )}
        {widget.kind === 'embed' && body('HTTPS-адрес или код iframe', embed, setEmbed, 3)}
        {widget.kind === 'flip' && (
          <>
            {body('Лицевая сторона', widget.front, (v) => patch({ front: v }), 4)}
            {body('Обратная сторона', widget.back, (v) => patch({ back: v }), 4)}
          </>
        )}
        {widget.kind === 'wheel' &&
          body(
            'Варианты, по одному на строку',
            widget.choices.join('\n'),
            (v) => patch({ choices: v.split('\n').slice(0, 24), result: -1 }),
            7
          )}
        {widget.kind === 'connector' && (
          <>
            <label className="ws-field">
              Стрелка
              <select
                value={widget.direction}
                onChange={(e) => patch({ direction: e.target.value as typeof widget.direction })}
              >
                <option value="none">Без стрелок</option>
                <option value="start">В начале</option>
                <option value="end">В конце</option>
                <option value="both">С обеих сторон</option>
              </select>
            </label>
            {(['start', 'end'] as const).map((key, i) => (
              <label className="ws-field" key={key}>
                {i ? 'Конец' : 'Начало'}
                <select
                  value={widget[key] ?? ''}
                  onChange={(e) => patch({ [key]: e.target.value || undefined })}
                >
                  <option value="">Свободный конец</option>
                  {[...items.values()]
                    .filter((e) => e.id !== element.id && e.widget?.kind !== 'connector')
                    .map((e) => (
                      <option value={e.id} key={e.id}>
                        {e.widget && 'title' in e.widget
                          ? e.widget.title
                          : e.text?.slice(0, 60) || `Объект · ${e.id.slice(0, 8)}`}
                      </option>
                    ))}
                </select>
              </label>
            ))}
          </>
        )}
      </fieldset>
      {widget.kind === 'embed' && widget.url && (
        <div className="embed-preview">
          <iframe
            src={widget.url}
            title={widget.title}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            loading="lazy"
          />
          <p>Если ресурс запрещает встраивание, откройте его отдельно.</p>
          <a href={widget.url} target="_blank" rel="noopener noreferrer">
            Открыть ссылку
          </a>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
}

export function IconPicker({
  onPick,
  onClose,
}: {
  onPick: (icon: (typeof icons)[number]) => void;
  onClose: () => void;
}) {
  const labels = [
    'Блеск',
    'Звезда',
    'Галочка',
    'Сердце',
    'Флаг',
    'Лампочка',
    'Человек',
    'Книга',
    'Метка',
    'Молния',
    'Цель',
    'Часы',
  ];
  return (
    <Dialog title="Иконки" onClose={onClose}>
      <div className="icon-catalog">
        {icons.map((icon, i) => (
          <button key={icon} className="btn-secondary" onClick={() => onPick(icon)}>
            <svg viewBox="0 0 24 24" width="32" height="32">
              <path
                d={iconPaths[icon]}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
            {labels[i]}
          </button>
        ))}
      </div>
    </Dialog>
  );
}

export function WidgetBar({
  el,
  userId,
  commit,
  activate,
  onMenu,
}: {
  el: BoardElement;
  userId: string;
  commit: Commit;
  activate: () => void;
  onMenu: (p: { x: number; y: number }) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const moving = useSelectionPanel(ref, bounds(el));
  const data = el.widget!;
  const edit = editable(el, userId) && !el.locked;
  const set = (patch: Partial<Widget>) =>
    commit({ update: [{ ...el, widget: { ...data, ...patch } as Widget }] });
  const [now, setNow] = useState(Date.now);
  const duration = data.kind === 'dice' ? diceDuration : wheelDuration;
  const visibleDuration = data.kind === 'dice' ? diceMotionDuration() : wheelDuration;
  const rolledAt = data.kind === 'dice' || data.kind === 'wheel' ? data.rolledAt : 0;
  useEffect(() => {
    if (!rolledAt) return;
    setNow(Date.now());
    const timers = [duration, visibleDuration].map((ms) =>
      setTimeout(() => setNow(Date.now()), Math.max(10, rolledAt + ms - Date.now())),
    );
    return () => timers.forEach(clearTimeout);
  }, [rolledAt, duration, visibleDuration]);
  const rolling = now < rolledAt + duration;
  const roll = () => {
    if (!edit || Date.now() < rolledAt + duration) return;
    getSocket().emit('roll-widget', el.id);
  };
  return (
    <div className="widget-bar selection-bar" ref={ref} data-moving={moving}>
      {data.kind === 'frame' && (
        <>
          <select
            aria-label="Формат фрейма"
            disabled={!edit}
            value={data.format}
            onChange={(e) => {
              const format = e.target.value as keyof typeof formats,
                f = formats[format];
              commit({
                update: [
                  {
                    ...el,
                    widget: { ...data, format },
                    width: f.width || el.width,
                    height: f.height || el.height,
                  },
                ],
              });
            }}
          >
            {Object.entries(formats).map(([v, f]) => (
              <option key={v} value={v}>
                {f.label}
              </option>
            ))}
          </select>
          <button title="Переименовать" disabled={!edit} onClick={activate}>
            {data.title}
          </button>
          <input
            type="color"
            aria-label="Цвет фрейма"
            disabled={!edit}
            value={el.fill || '#fffdfb'}
            onChange={(e) => commit({ update: [{ ...el, fill: e.target.value }] })}
          />
          <button
            aria-label={data.hidden ? 'Показать содержимое' : 'Скрыть содержимое'}
            disabled={!edit || !allows(state().role, state().permissions.hideFrames)}
            onClick={() => set({ hidden: !data.hidden })}
          >
            {data.hidden ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </>
      )}
      {(data.kind === 'dice' || data.kind === 'wheel') && (
        <>
          <button disabled={!edit || rolling} onClick={roll}>
            <RotateCw size={16} />
            {data.kind === 'dice' ? 'Бросить' : 'Крутить'}
          </button>
          <output>
            {now < rolledAt + visibleDuration
              ? '…'
              : data.kind === 'dice'
                ? 'Итог ' + data.result
                : data.choices[data.result] || 'Итог —'}
          </output>
          {data.kind === 'dice' ? (
            <>
              <input
                type="color"
                aria-label="Цвет кубика"
                disabled={!edit}
                value={el.fill || '#899472'}
                onChange={(e) => commit({ update: [{ ...el, fill: e.target.value }] })}
              />
              <select
                aria-label="Тип кубика"
                disabled={!edit || rolling}
                value={data.sides}
                onChange={(e) =>
                  set({ sides: Number(e.target.value) as typeof data.sides, result: 1 })
                }
              >
                {[4, 6, 8, 10, 12, 20, 100].map((n) => (
                  <option value={n} key={n}>
                    d{n}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <button disabled={!edit} onClick={activate}>
              Варианты
            </button>
          )}
        </>
      )}
      {[
        'connector',
        'document',
        'mind',
        'task',
        'kanban',
        'timeline',
        'table',
        'code',
        'embed',
        'flip',
      ].includes(data.kind) && (
        <button onClick={activate}>{edit ? 'Редактировать' : 'Открыть'}</button>
      )}
      {data.kind === 'flip' && (
        <>
          <input
            type="color"
            aria-label="Фон лицевой стороны"
            title="Фон лицевой стороны"
            disabled={!edit}
            value={data.frontColor ?? (el.fill?.startsWith('#') ? el.fill : '#fffdfb')}
            onChange={(e) => set({ frontColor: e.target.value })}
          />
          <input
            type="color"
            aria-label="Фон обратной стороны"
            title="Фон обратной стороны"
            disabled={!edit}
            value={data.backColor ?? (el.fill?.startsWith('#') ? el.fill : '#fffdfb')}
            onChange={(e) => set({ backColor: e.target.value })}
          />
        </>
      )}
      {['mind', 'document', 'task', 'kanban', 'timeline', 'table', 'embed'].includes(data.kind) && (
        <input
          type="color"
          aria-label={data.kind === 'mind' ? 'Фон узла' : 'Фон объекта'}
          title="Цвет фона"
          disabled={!edit}
          value={el.fill?.startsWith('#') ? el.fill : '#fffdfb'}
          onChange={(e) => commit({ update: [{ ...el, fill: e.target.value }] })}
        />
      )}
      {data.kind === 'mind' && data.parent && (
        <input
          type="color"
          aria-label="Цвет ветви"
          title="Цвет ветви"
          disabled={!edit}
          value={data.branchColor ?? '#878b73'}
          onChange={(e) => set({ branchColor: e.target.value })}
        />
      )}
      {(data.kind === 'connector' ||
        data.kind === 'icon' ||
        data.kind === 'mind' ||
        data.kind === 'flip' ||
        data.kind === 'document') && (
        <input
          type="color"
          aria-label={
            data.kind === 'connector' || data.kind === 'icon' ? 'Цвет контура' : 'Цвет текста'
          }
          title="Цвет"
          disabled={!edit}
          value={el.color?.startsWith('#') ? el.color : '#302e2b'}
          onChange={(e) => commit({ update: [{ ...el, color: e.target.value }] })}
        />
      )}
      {data.kind === 'flip' && (
        <button
          disabled={!edit}
          onClick={() => set({ flipped: !data.flipped, flippedAt: Date.now() })}
        >
          Перевернуть
        </button>
      )}
      <button
        aria-label={el.locked ? 'Разблокировать' : 'Заблокировать'}
        disabled={!editable(el, userId) || !allows(state().role, state().permissions.lock)}
        onClick={() => commit({ update: [{ ...el, locked: !el.locked }] })}
      >
        {el.locked ? <Lock size={16} /> : <Unlock size={16} />}
      </button>
      <button
        aria-label="Действия с объектом"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onMenu({ x: r.left, y: r.bottom });
        }}
      >
        <MoreHorizontal size={18} />
      </button>
    </div>
  );
}
