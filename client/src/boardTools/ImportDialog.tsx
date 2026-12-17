import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog } from '../workspace/Dialog';
import { createBoard } from '../api/boards';
import { getErrorMessage } from '../api/client';
import { readStructuredBoard, stageImport } from './importExternal';

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const [source, setSource] = useState<'holst' | 'miro'>('holst'),
    [file, setFile] = useState<File>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const navigate = useNavigate();
  async function importFile() {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const structured = /\.json$/i.test(file.name)
        ? await readStructuredBoard(file, source)
        : undefined;
      if (structured && !structured.elements.length)
        throw new Error('В экспорте не найдено поддерживаемых объектов');
      if (!structured && !/\.(pdf|png|jpe?g|webp)$/i.test(file.name))
        throw new Error('Выберите PDF, PNG, JPEG, WebP или JSON из Miro API.');
      if (!structured && file.size > 10 * 1024 * 1024)
        throw new Error('Плоский экспорт должен занимать не больше 10 МБ.');
      const board = await createBoard(
        file.name.replace(/\.[^.]+$/, '').slice(0, 100) || 'Импорт доски'
      );
      stageImport(board.id, { file, source, structured });
      navigate('/board/' + board.id);
    } catch (error) {
      setError(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Импорт доски"
      onClose={onClose}
      busy={busy}
      footer={
        <button className="btn-primary" disabled={busy || !file} onClick={() => void importFile()}>
          {busy ? 'Подготовка…' : 'Импортировать'}
        </button>
      }
    >
      <label className="ws-field">
        Источник
        <select value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
          <option value="holst">Holst</option>
          <option value="miro">Miro</option>
        </select>
      </label>
      <p>
        {source === 'miro'
          ? 'Поддерживается JSON ответа Miro REST API со списком элементов, а также PDF и изображения. Файл резервной копии RTB требует экспорта из Miro в один из поддерживаемых форматов.'
          : 'Загрузите PDF или изображение, экспортированное из Holst.'}
      </p>
      <p>
        Плоский экспорт появится как файл. Исходные элементы можно редактировать при импорте
        поддерживаемых структурированных данных.
      </p>
      <label className="ws-field">
        Файл
        <input
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.webp,.json"
          onChange={(e) => setFile(e.target.files?.[0])}
        />
      </label>
      {error && (
        <p className="ws-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
