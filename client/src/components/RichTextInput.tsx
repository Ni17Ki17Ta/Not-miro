import { useRef, type CSSProperties, type RefObject } from 'react';
import type { BoardElement } from '../types';
import { replaceText, type TextRange } from '../workspace/richText';

const selection = (area: HTMLTextAreaElement): TextRange => ({
  start: area.selectionStart,
  end: area.selectionEnd,
});

export function RichTextInput({
  el,
  label,
  onChange,
  onSelection,
  inputRef,
  style,
}: {
  el: BoardElement;
  label: string;
  onChange: (el: BoardElement) => void;
  onSelection: (range: TextRange) => void;
  inputRef?: RefObject<HTMLTextAreaElement>;
  style?: CSSProperties;
}) {
  const before = useRef<TextRange>();
  return (
    <textarea
      ref={inputRef}
      autoFocus
      aria-label={label}
      value={el.text ?? ''}
      maxLength={20000}
      style={style}
      onSelect={(event) => onSelection(selection(event.currentTarget))}
      onKeyDown={(event) => {
        before.current = selection(event.currentTarget);
      }}
      onBeforeInput={(event) => {
        before.current = selection(event.currentTarget);
      }}
      onChange={(event) => {
        onChange(replaceText(el, event.currentTarget.value, before.current));
        before.current = undefined;
        onSelection(selection(event.currentTarget));
      }}
    />
  );
}
