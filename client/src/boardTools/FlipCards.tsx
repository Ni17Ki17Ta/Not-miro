import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type FormEvent,
} from 'react';
import { ArrowLeftRight, Link2, Lock, MoreHorizontal, Pencil, Unlock } from 'lucide-react';
import { allows } from '../../../server/src/services/accessPolicy';
import { webLink } from '../../../server/src/socket/richText';
import type { FlipSide } from '../../../server/src/socket/widgetSchema';
import { editable, state, type Commit } from '../canvas/edit';
import { fit, screen } from '../canvas/render';
import { useSelectionPanel } from '../canvas/useSelectionPanel';
import { RichTextInput } from '../components/RichTextInput';
import { TextControls } from '../components/TextControls';
import { bounds } from '../drawing/bounds';
import { useBoardStore } from '../store/board';
import type { BoardElement } from '../types';
import {
  replaceText,
  richLayout,
  styleText,
  textStyle,
  type TextRange,
} from '../workspace/richText';
import { flipFace, flipInsets, flipSideFor, isFlip, type FlipElement } from './flipModel';
import { shown } from './model';

type Draft = { id: string; side: FlipSide; face: BoardElement; initial: BoardElement };
type LinkForm = {
  mode: 'text' | 'object';
  url: string;
  label: string;
  range: TextRange;
  error?: string;
};
const emptyRange = { start: 0, end: 0 };

export function showFlipSide(id: string, side: FlipSide, animate = false) {
  const views = new Map(state().flipViews);
  views.set(id, { side, changedAt: animate ? Date.now() : 0 });
  useBoardStore.setState({ flipViews: views });
}

function linkedRange(face: BoardElement, selected: TextRange) {
  const runs = face.richText?.runs ?? [];
  const index = runs.findIndex(
    (run) => run.style.link && run.start <= selected.start && run.end > selected.start,
  );
  const url = runs[index]?.style.link;
  if (selected.start !== selected.end || !url) return { range: selected, url: url ?? '' };
  let first = index,
    last = index;
  while (runs[first - 1]?.end === runs[first].start && runs[first - 1]?.style.link === url) first--;
  while (runs[last + 1]?.start === runs[last].end && runs[last + 1]?.style.link === url) last++;
  return { range: { start: runs[first].start, end: runs[last].end }, url };
}

function TextLinks({ face, scale }: { face: BoardElement; scale: number }) {
  const links: { url: string; label: string; x: number; top: number; y: number; width: number }[] =
    [];
  for (const run of richLayout(face).ink) {
    if (!run.style.link || run.y > (face.height ?? 0)) continue;
    const last = links.at(-1),
      top = run.y - run.style.fontSize;
    if (
      last?.url === run.style.link &&
      last.y === run.y &&
      Math.abs(last.x + last.width - run.x) < 0.1
    ) {
      last.label += run.text;
      last.width += run.width;
      last.top = Math.min(last.top, top);
    } else {
      links.push({
        url: run.style.link,
        label: run.text,
        x: run.x,
        y: run.y,
        top,
        width: run.width,
      });
    }
  }
  return links.map(
    ({ url, label, x, top, y, width }, i) =>
      webLink.safeParse(url).success &&
      label.trim() && (
        <a
          key={i}
          className="flip-text-link"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          title={url}
          aria-label={label.trim()}
          style={{
            left: (flipInsets.x + x) * scale,
            top: (flipInsets.y + top) * scale,
            width: width * scale,
            height: (y - top + 3) * scale,
          }}
        />
      ),
  );
}

export function FlipCards({
  userId,
  request,
  onHandled,
  commit,
  onMenu,
}: {
  userId: string;
  request?: string;
  onHandled: () => void;
  commit: Commit;
  onMenu?: (point: { x: number; y: number }) => void;
}) {
  const elements = useBoardStore((s) => s.elements);
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const views = useBoardStore((s) => s.flipViews);
  const view = useBoardStore((s) => s.viewport);
  const role = useBoardStore((s) => s.role);
  const lockRule = useBoardStore((s) => s.permissions.lock);
  const flips = useMemo(() => shown(elements).filter(isFlip), [elements]);
  const selected =
    selectedIds.length === 1 ? flips.find((el) => el.id === selectedIds[0]) : undefined;
  const [draft, setDraft] = useState<Draft>();
  const [range, setRange] = useState<TextRange>(emptyRange);
  const [menu, showMenu] = useState(false);
  const [link, setLink] = useState<LinkForm>();
  const [titleOpen, showTitle] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const moving = useSelectionPanel(bar, selected && bounds(selected));
  const liveDraft =
    draft && flips.find((el) => el.id === draft.id && !el.locked && editable(el, userId));

  const start = (el: FlipElement) => {
    if (el.locked || !editable(el, userId)) return;
    const side = flipSideFor(el, views.get(el.id)),
      face = flipFace(el, side);
    if ((el.width ?? 0) * view.scale < 150 || (el.height ?? 0) * view.scale < 125)
      state().setViewport(fit(bounds(el)));
    setRange(emptyRange);
    setDraft({ id: el.id, side, face, initial: face });
  };
  function finish() {
    if (draft && liveDraft) {
      const { initial, face, side } = draft;
      const field = side === 'front' ? 'frontRich' : 'backRich';
      const dirty = face.text !== initial.text || face.richText !== initial.richText;
      const current = state().elements.get(liveDraft.id);
      if (
        dirty &&
        current &&
        isFlip(current) &&
        !current.locked &&
        (face.text !== current.widget[side] || face.richText !== current.widget[field])
      ) {
        const widget = { ...current.widget, [side]: face.text ?? '', [field]: face.richText };
        if (!commit({ update: [{ ...current, widget }], flipSide: side })) return false;
      }
    }
    setDraft(undefined);
    setLink(undefined);
    return true;
  }
  useEffect(() => {
    if (!request) return;
    const el = flips.find((item) => item.id === request);
    if (el && draft?.id !== el.id && finish()) start(el);
    onHandled();
  }, [request]);
  useEffect(() => {
    if (draft && !liveDraft) {
      setDraft(undefined);
      setLink(undefined);
    }
  }, [draft?.id, liveDraft?.id]);
  useEffect(() => {
    showMenu(false);
    setLink(undefined);
    showTitle(false);
  }, [selected?.id, selected?.locked]);
  useEffect(() => {
    if (!draft && !menu && !link && !titleOpen) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (
        bar.current?.contains(target) ||
        input.current?.contains(target) ||
        target.closest('[data-flip-control]')
      )
        return;
      finish();
      showMenu(false);
      showTitle(false);
    };
    window.addEventListener('pointerdown', outside, true);
    return () => window.removeEventListener('pointerdown', outside, true);
  });

  const update = (el: FlipElement, patch: Partial<FlipElement['widget']>) => {
    const current = state().elements.get(el.id);
    if (current && isFlip(current) && !current.locked)
      commit({ update: [{ ...current, widget: { ...current.widget, ...patch } }] });
  };
  const changeFace = (face: BoardElement) => setDraft((d) => d && { ...d, face });
  const leaveEditor = (event: FocusEvent) => {
    const next = event.relatedTarget;
    if (draft && next instanceof HTMLElement && !next.closest('[data-flip-control], .flip-bar'))
      finish();
  };
  const turn = (el: FlipElement) => {
    if (!finish()) return;
    const side = flipSideFor(el, views.get(el.id));
    showFlipSide(el.id, side === 'front' ? 'back' : 'front', true);
  };
  const openLink = (mode: LinkForm['mode'], el: FlipElement) => {
    showMenu(false);
    if (mode === 'object') {
      setLink({ mode, url: el.widget.objectLink ?? '', label: '', range: emptyRange });
      return;
    }
    const face = draft?.face ?? flipFace(el, flipSideFor(el, views.get(el.id)));
    const selected = linkedRange(face, draft ? range : emptyRange);
    if (!draft) start(el);
    setLink({ mode, ...selected, label: '' });
  };
  const applyLink = (event: FormEvent, remove = false) => {
    event.preventDefault();
    if (!link || !selected || selected.locked) return;
    const url = link.url.trim();
    if (!remove && !webLink.safeParse(url).success) {
      setLink({ ...link, error: 'Введите полный адрес, начинающийся с https:// или http://' });
      return;
    }
    if (link.mode === 'object') {
      update(selected, { objectLink: remove ? undefined : url });
    } else if (draft) {
      let face = draft.face;
      let target = link.range;
      if (target.start === target.end && !remove) {
        const label = link.label.trim() || url;
        const original = face.text ?? '';
        const inserted = original.slice(0, target.start) + label + original.slice(target.end);
        if (inserted.length > 20000) {
          setLink({ ...link, error: 'Текст карточки слишком длинный' });
          return;
        }
        face = replaceText(face, inserted, target);
        target = { start: target.start, end: target.start + label.length };
      }
      if (target.start < target.end)
        changeFace(styleText(face, target, { link: remove ? null : url }));
      setRange(target);
      requestAnimationFrame(() => {
        input.current?.focus();
        input.current?.setSelectionRange(target.start, target.end);
      });
    }
    setLink(undefined);
  };

  return (
    <>
      {flips.map((el) => {
        const origin = screen(el, view),
          side = flipSideFor(el, views.get(el.id));
        const face = flipFace(el, side),
          active = draft?.id === el.id && !!liveDraft;
        const w = (el.width ?? 0) * view.scale,
          h = (el.height ?? 0) * view.scale;
        const color = el.widget[side === 'front' ? 'frontColor' : 'backColor'] ?? el.fill;
        const style = draft && active ? textStyle(draft.face) : undefined;
        return (
          <div
            className="flip-card-controls"
            key={el.id}
            data-flip-id={el.id}
            data-flip-side={side}
            style={
              {
                left: origin.x,
                top: origin.y,
                width: w,
                height: h,
                transform: 'rotate(' + (el.rotation ?? 0) + 'deg)',
                '--card-fill': color,
              } as CSSProperties
            }
          >
            {!moving && !active && !!face.richText && <TextLinks face={face} scale={view.scale} />}
            {!moving && el.widget.objectLink && webLink.safeParse(el.widget.objectLink).success && (
              <a
                className="flip-object-link"
                href={el.widget.objectLink}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Открыть ссылку карточки"
                title={el.widget.objectLink}
              >
                <Link2 size={16} />
              </a>
            )}
            {active && draft && style && (
              <div
                className="flip-face-editor"
                data-flip-control
                onBlur={leaveEditor}
                style={{
                  inset: `${Math.min(38 * view.scale, h / 3)}px ${Math.min(12 * view.scale, w / 12)}px ${Math.min(40 * view.scale, h / 3)}px`,
                }}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (
                    event.key === 'Escape' ||
                    (event.key === 'Enter' && (event.ctrlKey || event.metaKey))
                  ) {
                    event.preventDefault();
                    finish();
                  }
                }}
              >
                <RichTextInput
                  el={draft.face}
                  inputRef={input}
                  label={side === 'front' ? 'Текст лицевой стороны' : 'Текст обратной стороны'}
                  onChange={changeFace}
                  onSelection={setRange}
                  style={{
                    fontFamily: style.fontFamily,
                    fontSize: Math.max(12, style.fontSize * view.scale),
                    color: style.color,
                    fontWeight: style.bold ? 'bold' : 'normal',
                    fontStyle: style.italic ? 'italic' : 'normal',
                    textDecoration: style.underline ? 'underline' : undefined,
                    textAlign: draft.face.richText?.paragraphs?.[0]?.align,
                  }}
                />
              </div>
            )}
            {!moving && (
              <button
                className="flip-turn"
                type="button"
                aria-label="Перевернуть карточку"
                data-flip-control
                title="Перевернуть карточку"
                onClick={() => turn(el)}
              >
                <ArrowLeftRight size={14} />
                {w >= 100 && <span>Перевернуть</span>}
              </button>
            )}
          </div>
        );
      })}
      {selected && (
        <div
          className="widget-bar selection-bar flip-bar"
          ref={bar}
          data-moving={moving}
          onBlur={leaveEditor}
          aria-label="Свойства флип-карточки"
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') {
              setLink(undefined);
              showMenu(false);
              showTitle(false);
            }
          }}
        >
          {!selected.locked && editable(selected, userId) && (
            <>
              {(['front', 'back'] as const).map((side) => {
                const field = side === 'front' ? 'frontColor' : 'backColor';
                const label = side === 'front' ? 'Фон лицевой стороны' : 'Фон обратной стороны';
                return (
                  <input
                    key={side}
                    type="color"
                    aria-label={label}
                    title={label}
                    value={
                      selected.widget[field] ??
                      (selected.fill?.startsWith('#') ? selected.fill : '#fffdfb')
                    }
                    onChange={(event) => update(selected, { [field]: event.target.value })}
                  />
                );
              })}
              {draft?.id === selected.id && liveDraft ? (
                <>
                  <TextControls el={draft.face} range={range} onChange={changeFace} />
                  <button type="button" onClick={finish}>
                    Готово
                  </button>
                </>
              ) : (
                <button
                  aria-label="Редактировать сторону"
                  title="Редактировать сторону"
                  onClick={() => start(selected)}
                >
                  <Pencil size={16} />
                </button>
              )}
              <button
                type="button"
                aria-label="Ссылки карточки"
                title="Ссылки карточки"
                aria-expanded={menu || !!link}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setLink(undefined);
                  showMenu(!menu);
                }}
              >
                <Link2 size={17} />
              </button>
            </>
          )}
          {(selected.locked || (editable(selected, userId) && allows(role, lockRule))) && (
            <button
              type="button"
              aria-label={selected.locked ? 'Разблокировать' : 'Заблокировать'}
              disabled={!editable(selected, userId) || !allows(role, lockRule)}
              title={selected.locked ? 'Разблокировать' : 'Заблокировать'}
              onClick={() => {
                if (finish()) {
                  const current = state().elements.get(selected.id);
                  if (current) commit({ update: [{ ...current, locked: !current.locked }] });
                }
              }}
            >
              {selected.locked ? <Lock size={16} /> : <Unlock size={16} />}
            </button>
          )}
          {onMenu && (
            <button
              type="button"
              aria-label="Действия с флип-карточкой"
              title="Действия с флип-карточкой"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                if (finish()) onMenu({ x: rect.left, y: rect.bottom });
              }}
            >
              <MoreHorizontal size={17} />
            </button>
          )}
          {!selected.locked && editable(selected, userId) && (
            <button
              aria-label="Название карточки"
              title="Название карточки"
              type="button"
              onClick={() => showTitle(!titleOpen)}
            >
              Aa
            </button>
          )}
          {titleOpen && (
            <form
              className="flip-link-form"
              onSubmit={(event) => {
                event.preventDefault();
                const title = new FormData(event.currentTarget).get('title');
                if (typeof title === 'string') update(selected, { title });
                showTitle(false);
              }}
            >
              <label>
                Название карточки
                <input
                  name="title"
                  autoFocus
                  maxLength={200}
                  defaultValue={selected.widget.title}
                />
              </label>
              <button>Сохранить</button>
            </form>
          )}
          {menu && (
            <div className="flip-link-form" aria-label="Действия со ссылками">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => openLink('text', selected)}
              >
                Вставить ссылку в текст
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => openLink('object', selected)}
              >
                Добавить ссылку к объекту
              </button>
            </div>
          )}
          {link && (
            <form className="flip-link-form" onSubmit={applyLink}>
              {link.mode === 'text' && link.range.start === link.range.end && (
                <label>
                  Подпись ссылки
                  <input
                    value={link.label}
                    onChange={(e) => setLink({ ...link, label: e.target.value })}
                  />
                </label>
              )}
              <label>
                Адрес ссылки
                <input
                  autoFocus
                  type="url"
                  required
                  maxLength={2048}
                  value={link.url}
                  onChange={(event) =>
                    setLink({ ...link, url: event.target.value, error: undefined })
                  }
                />
              </label>
              {link.error && <p role="alert">{link.error}</p>}
              <div className="poll-actions">
                <button>Сохранить ссылку</button>
                {(link.mode === 'object'
                  ? !!selected.widget.objectLink
                  : !!draft && !!textStyle(draft.face, link.range.start).link) && (
                  <button type="button" onClick={(e) => applyLink(e, true)}>
                    Удалить ссылку
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      )}
    </>
  );
}
