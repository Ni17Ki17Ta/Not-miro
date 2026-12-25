import { useId, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useBoardStore } from '../store/board';
import { searchObjects, type SearchResult } from './search';

export function BoardSearch({
  note,
  onChoose,
  onClose,
}: {
  note: string;
  onChoose: (result: SearchResult) => void;
  onClose: () => void;
}) {
  const elements = useBoardStore((s) => s.elements);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const results = useMemo(() => searchObjects(elements, note, query), [elements, note, query]);
  const position = Math.min(index, results.length - 1);
  return (
    <section
      className="board-panel board-search"
      aria-label="Поиск по доске"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="board-panel-heading">
        <Search size={18} />
        <input
          autoFocus
          role="combobox"
          aria-label="Поиск по доске"
          aria-controls={id}
          aria-expanded={results.length > 0}
          aria-autocomplete="list"
          aria-activedescendant={position < 0 ? undefined : id + '-' + position}
          placeholder="Текст, тип или имя файла"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (!results.length) return;
              const next =
                (position + results.length + (event.key === 'ArrowDown' ? 1 : -1)) % results.length;
              setIndex(next);
              list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
            }
            if (event.key === 'Enter' && results[position]) {
              event.preventDefault();
              onChoose(results[position]);
            }
          }}
        />
        <button className="icon-btn" type="button" aria-label="Закрыть поиск" onClick={onClose}>
          <X size={17} />
        </button>
      </div>
      <div
        id={id}
        role="listbox"
        aria-label="Результаты поиска"
        ref={list}
        className="board-search-results"
      >
        {results.map((result, i) => (
          <div
            id={id + '-' + i}
            role="option"
            aria-selected={i === position}
            key={result.id + (result.side ?? '')}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onChoose(result)}
          >
            <strong>
              {result.type}
              {result.side && (result.side === 'front' ? ' · лицевая сторона' : ' · оборот')}
            </strong>
            <span>{result.snippet}</span>
          </div>
        ))}
      </div>
      {query.trim() && !results.length && <p role="status">Ничего не найдено</p>}
    </section>
  );
}
