import { AlignLeft, AlignCenter, AlignRight, Bold, Italic, Underline } from 'lucide-react';
import type { BoardElement } from '../types';
import {
  fonts,
  paragraphIndex,
  styleParagraphs,
  styleText,
  textStyle,
  type TextRange,
} from '../workspace/richText';

export function TextControls({
  el,
  range,
  onChange,
}: {
  el: BoardElement;
  range?: TextRange;
  onChange: (el: BoardElement) => void;
}) {
  const selection = range && range.end > range.start ? range : undefined;
  const style = textStyle(el, selection?.start);
  const paragraph = el.richText?.paragraphs?.[paragraphIndex(el.text ?? '', range?.start ?? 0)];
  return (
    <div
      className="text-controls"
      role="toolbar"
      aria-label="Форматирование текста"
      onMouseDown={(event) => {
        if ((event.target as HTMLElement).closest('button')) event.preventDefault();
      }}
    >
      <select
        aria-label="Шрифт текста"
        value={style.fontFamily}
        onChange={(event) => onChange(styleText(el, selection, { fontFamily: event.target.value }))}
      >
        {(!fonts.includes(style.fontFamily) ? [style.fontFamily, ...fonts] : fonts).map((font) => (
          <option key={font}>{font}</option>
        ))}
      </select>
      <input
        key={style.fontSize}
        aria-label="Размер текста"
        type="number"
        min={6}
        max={300}
        defaultValue={style.fontSize}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        onBlur={(event) => {
          if (event.currentTarget.validity.valid && event.target.value)
            onChange(styleText(el, selection, { fontSize: Number(event.target.value) }));
        }}
      />
      <input
        type="color"
        aria-label="Цвет текста"
        title="Цвет текста"
        value={/^#[0-9a-f]{6}$/i.test(style.color) ? style.color : '#302e2b'}
        onChange={(event) => onChange(styleText(el, selection, { color: event.target.value }))}
      />
      {(
        [
          ['bold', 'Жирный', Bold],
          ['italic', 'Курсив', Italic],
          ['underline', 'Подчёркнутый', Underline],
        ] as const
      ).map(([key, label, Icon]) => (
        <button
          key={key}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={!!style[key]}
          onClick={() => onChange(styleText(el, selection, { [key]: !style[key] }))}
        >
          <Icon size={16} />
        </button>
      ))}
      {(
        [
          ['left', 'По левому краю', AlignLeft],
          ['center', 'По центру', AlignCenter],
          ['right', 'По правому краю', AlignRight],
        ] as const
      ).map(([key, label, Icon]) => (
        <button
          key={key}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={(paragraph?.align ?? 'left') === key}
          onClick={() => onChange(styleParagraphs(el, range, { align: key }))}
        >
          <Icon size={16} />
        </button>
      ))}
      <input
        type="color"
        aria-label="Цвет маркера"
        title="Цвет маркера"
        value={style.highlight ?? '#fff09c'}
        onChange={(event) => onChange(styleText(el, selection, { highlight: event.target.value }))}
      />
      <button
        type="button"
        aria-pressed={!!style.highlight}
        onClick={() =>
          onChange(styleText(el, selection, { highlight: style.highlight ? null : '#fff09c' }))
        }
      >
        Маркер
      </button>
      <select
        aria-label="Список"
        title="Список"
        value={paragraph?.list ?? 'none'}
        onChange={(event) =>
          onChange(
            styleParagraphs(el, range, {
              list: event.target.value as 'none' | 'bullet' | 'number',
            }),
          )
        }
      >
        <option value="none">Без списка</option>
        <option value="bullet">Маркированный</option>
        <option value="number">Нумерованный</option>
      </select>
    </div>
  );
}
