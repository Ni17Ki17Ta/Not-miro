import { Dialog } from '../workspace/Dialog';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { api, getErrorMessage } from '../api/client';
import { overview, online, type Overview, type Online, type AdminUser, type UserPage, type DeletionPreview, type DailyStats } from '../api/admin';
import './Admin.css';

const dateTime = (value: string) => new Date(value).toLocaleString('ru-RU');
type Action = { kind: 'block' | 'unblock'; user: AdminUser } | { kind: 'delete'; user: DeletionPreview };

function TrafficChart({ rows }: { rows: DailyStats[] }) {
  const metrics = [{ key: 'visits', label: 'Посещения', color: '#5f6b3b' },
    { key: 'newVisitors', label: 'Новые посетители', color: '#a3533b' },
    { key: 'registrations', label: 'Новые регистрации', color: '#66537b' }] as const;
  const [shown, setShown] = useState<string[]>(metrics.map((m) => m.key));
  const max = Math.max(1, ...rows.flatMap((row) => metrics.filter((m) => shown.includes(m.key)).map((m) => row[m.key])));
  const x = (index: number) => 48 + index / Math.max(1, rows.length - 1) * 860;
  const y = (value: number) => 220 - value / max * 180;
  return <>
    <div className="admin-chart-legend">{metrics.map((metric) => <label key={metric.key} style={{ color: metric.color }}>
      <input type="checkbox" checked={shown.includes(metric.key)} onChange={() => setShown((current) => current.includes(metric.key)
        ? current.filter((key) => key !== metric.key) : [...current, metric.key])} />{metric.label}
    </label>)}</div>
    {!rows.length ? <p className="admin-empty">Данных пока нет. Прошлые посещения не восстанавливаются.</p> : <>
      <div className="admin-points"><svg className="admin-chart" viewBox="0 0 960 270" role="img" aria-label="Посещения, новые браузеры и регистрации по дням UTC">
        {[0, 0.5, 1].map((part) => <g key={part}>
          <line x1="48" x2="908" y1={y(max * part)} y2={y(max * part)} stroke="#ded7d0" />
          <text x="38" y={y(max * part) + 4} textAnchor="end">{(max * part).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}</text>
        </g>)}
        {metrics.filter((metric) => shown.includes(metric.key)).map((metric) => <g key={metric.key}>
          <polyline fill="none" stroke={metric.color} strokeWidth="2.5" strokeLinejoin="round"
            points={rows.map((row, i) => `${x(i)},${y(row[metric.key])}`).join(' ')} />
          {rows.map((row, i) => <circle key={row.date} cx={x(i)} cy={y(row[metric.key])} r="3" fill={metric.color}>
            <title>{row.date}: {metric.label} — {row[metric.key]}</title>
          </circle>)}
        </g>)}
        {rows.filter((_, i) => i === 0 || i === rows.length - 1 || i % Math.max(1, Math.ceil(rows.length / 6)) === 0).map((row) =>
          <text key={row.date} x={x(rows.indexOf(row))} y="248" textAnchor="middle">{row.date.slice(5).split('-').reverse().join('.')}</text>)}
      </svg></div>
      <details><summary>Точные значения по дням</summary><div className="admin-table-scroll"><table>
        <thead><tr><th>Дата, UTC</th>{metrics.map((m) => <th key={m.key}>{m.label}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.date}><td>{row.date}</td>{metrics.map((m) => <td key={m.key}>{row[m.key]}</td>)}</tr>)}</tbody>
      </table></div></details>
    </>}
  </>;
}

function ConfirmAction({ action, busy, onClose, onConfirm }: { action: Action; busy: boolean; onClose: () => void; onConfirm: (email: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [email, setEmail] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  const deleting = action.kind === 'delete';
  return <dialog ref={dialog} className="admin-confirm" aria-labelledby="admin-confirm-title" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
    <h2 id="admin-confirm-title">{deleting ? 'Удалить пользователя навсегда?' : action.kind === 'block' ? 'Заблокировать доступ?' : 'Разблокировать доступ?'}</h2>
    <p><strong>{action.user.name}</strong><br />{action.user.email}</p>
    {action.kind === 'delete' ? <>
      <p>Будут удалены аккаунт и все его доски (<strong>{action.user.boards}</strong>) со всем содержимым и приглашениями. Активные сессии будут отключены.</p>
      <p>Объекты, созданные на чужих досках, останутся. Обезличенные дневные счётчики также сохранятся. Восстановить удаление через сайт нельзя.</p>
      <label>Для подтверждения введите email пользователя<input autoFocus value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" disabled={busy} /></label>
    </> : <p>{action.kind === 'block'
      ? 'Доступ к API и обновлению сессии прекратится. Открытые соединения будут отключены. Доски и данные сохранятся.'
      : 'Пользователь сможет войти снова. Ранее отозванные сессии останутся недействительными.'}</p>}
    <div className="admin-actions"><button className="btn-secondary" onClick={onClose} disabled={busy}>Отмена</button>
      <button className={deleting || action.kind === 'block' ? 'btn-danger' : 'btn-primary'} disabled={busy || (deleting && email !== action.user.email)}
        onClick={() => onConfirm(email)}>{busy ? 'Выполняется…' : deleting ? 'Удалить навсегда' : action.kind === 'block' ? 'Заблокировать' : 'Разблокировать'}</button></div>
  </dialog>;
}

type Limits = {
  maxUploadMiB: number;
  totalUploadMiB: number | null;
  uploadsEnabled: boolean;
  boardsEnabled: boolean;
  usedBytes: number;
};
function AccountLimits({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const [record, setRecord] = useState<Limits>(),
    [max, setMax] = useState('10'),
    [total, setTotal] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const path = '/admin/users/' + user.id + '/limits';
  useEffect(() => {
    const controller = new AbortController();
    void api
      .get<Limits>(path, { signal: controller.signal })
      .then(({ data }) => {
        setRecord(data);
        setMax(String(data.maxUploadMiB));
        setTotal(data.totalUploadMiB === null ? '' : String(data.totalUploadMiB));
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(getErrorMessage(e));
      });
    return () => controller.abort();
  }, [path]);
  return (
    <Dialog title={'Лимиты и функции · ' + user.name} onClose={onClose} busy={busy}>
      {error && (
        <p role="alert" className="ws-error">
          {error}
        </p>
      )}
      {!record && !error && <p role="status">Загрузка настроек…</p>}
      {record && (
        <form
          className="account-limits"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            try {
              await api.patch(path, {
                maxUploadMiB: Number(max),
                totalUploadMiB: total === '' ? null : Number(total),
                uploadsEnabled: record.uploadsEnabled,
                boardsEnabled: record.boardsEnabled,
              });
              onClose();
            } catch (error) {
              setError(getErrorMessage(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          <p>
            Занято{' '}
            {(record.usedBytes / (1024 * 1024)).toLocaleString('ru-RU', {
              maximumFractionDigits: 2,
            })}{' '}
            МиБ оригиналами и вставленными изображениями.
          </p>
          <label className="ws-field">
            Максимальный размер одного файла, МиБ
            <input
              required
              type="number"
              min={1}
              max={10}
              value={max}
              onChange={(event) => setMax(event.target.value)}
            />
          </label>
          <label className="ws-field">
            Общий объём вложений пользователя, МиБ
            <input
              type="number"
              min={0}
              max={100000}
              placeholder="Без лимита"
              value={total}
              onChange={(event) => setTotal(event.target.value)}
            />
          </label>
          <label className="ws-check">
            <input
              type="checkbox"
              checked={record.uploadsEnabled}
              onChange={(event) => setRecord({ ...record, uploadsEnabled: event.target.checked })}
            />
            Загрузка файлов и вставка изображений
          </label>
          <label className="ws-check">
            <input
              type="checkbox"
              checked={record.boardsEnabled}
              onChange={(event) => setRecord({ ...record, boardsEnabled: event.target.checked })}
            />
            Создание, импорт и дублирование досок
          </label>
          <div className="widget-row">
            <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
              Отмена
            </button>
            <button className="btn-primary" disabled={busy}>
              Сохранить
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export default function Admin() {
  const [limitsUser, setLimitsUser] = useState<AdminUser>();
  const user = useAuthStore((s) => s.user);
  const [stats, setStats] = useState<Overview | null>(null);
  const [active, setActive] = useState<Online | null>(null);
  const [users, setUsers] = useState<UserPage | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!user?.isAdmin) return;
    try {
      const [summary, presence] = await Promise.all([overview(), online()]);
      setStats(summary); setActive(presence); setUpdatedAt(new Date().toISOString()); setError('');
    } catch (err) { setError(getErrorMessage(err)); }
  }, [user?.isAdmin]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!user?.isAdmin) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoadingUsers(true);
      void api.get<UserPage>('/admin/users', { params: { page, q: search }, signal: controller.signal })
        .then((res) => { if (!controller.signal.aborted) setUsers(res.data); })
        .catch((err) => { if (!controller.signal.aborted) setError(getErrorMessage(err)); })
        .finally(() => { if (!controller.signal.aborted) setLoadingUsers(false); });
    }, 250);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [user?.isAdmin, page, search, revision]);

  const openDelete = async (target: AdminUser) => {
    setBusy(true);
    try { setAction({ kind: 'delete', user: (await api.get<DeletionPreview>(`/admin/users/${target.id}/deletion-preview`)).data }); }
    catch (err) { setError(getErrorMessage(err)); }
    finally { setBusy(false); }
  };
  const confirm = async (email: string) => {
    if (!action) return;
    setBusy(true);
    try {
      if (action.kind === 'delete') await api.delete(`/admin/users/${action.user.id}`, { data: { confirmEmail: email, expectedBoards: action.user.boards } });
      else await api.patch(`/admin/users/${action.user.id}/block`, { blocked: action.kind === 'block' });
      setAction(null); setRevision((n) => n + 1); void refresh();
    } catch (err) { setError(getErrorMessage(err)); setAction(null); }
    finally { setBusy(false); }
  };

  if (!user?.isAdmin) return <Navigate to="/" replace />;
  return <main className="admin-page"><div className="admin-container">
    <header className="admin-header"><div><Link to="/">← Мои доски</Link><h1>Управление сайтом</h1><p>Администратор · {user.email}</p></div>
      <div><button className="btn-secondary" onClick={() => { void refresh(); setRevision((n) => n + 1); }}>Обновить</button>
        {updatedAt && <p>Обновлено {dateTime(updatedAt)}</p>}</div></header>
    {error && <div role="alert" className="admin-error">{error}</div>}
    <section className="admin-metrics" aria-label="Общие показатели">
      <article><span>Пользователей в базе</span><strong>{stats?.users ?? '—'}</strong></article>
      <article><span>Досок на сайте</span><strong>{stats?.boards ?? '—'}</strong></article>
      <article><span>Активных пользователей</span><strong>{active?.count ?? '—'}</strong></article>
    </section>
    <section className="admin-section"><h2>Посещаемость · последние 30 дней</h2>
      <p className="admin-muted">{stats?.startedAt ? `Сбор начат ${dateTime(stats.startedAt)}. Первый день может быть неполным. Дни графика — UTC.` : 'Сбор статистики ещё не начался.'} До начала сбора статистика недоступна.</p>
      <TrafficChart rows={stats?.series ?? []} />
      <p className="admin-muted">Посещение — первая активность после 30 минут отсутствия. Новый посетитель — новый анонимный браузерный ID, а не обязательно новый человек. Cookie, приватный режим и отказ от отслеживания влияют на оценку. Регистрации считаются отдельно.</p>
    </section>
    <section className="admin-section"><h2>Сейчас работают · {active?.count ?? '—'}</h2>
      <p className="admin-muted">Уникальные аккаунты с видимой вкладкой и действиями за последние 5 минут. Сигнал активности действителен 90 секунд. Несколько вкладок или сокетов не увеличивают число пользователей.</p>
      {!active ? <p>Загрузка…</p> : !active.users.length ? <p className="admin-empty">Сейчас нет активных пользователей.</p> :
        <ul className="admin-online">{active.users.map((person) => <li key={person.id}><div><strong>{person.name}</strong><span>{person.email}</span></div><span>Активных вкладок: {person.tabs}</span></li>)}</ul>}
    </section>
    <section className="admin-section"><div className="admin-users-header"><h2>Зарегистрированные пользователи · {users?.total ?? '—'}</h2>
      <label>Поиск по имени или email<input type="search" value={search} maxLength={120} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Имя или email" /></label></div>
      <div className="admin-table-scroll" aria-busy={loadingUsers}><table><thead><tr><th>Пользователь</th><th>Зарегистрирован</th><th>Досок</th><th>Статус</th><th>Действия</th></tr></thead>
        <tbody>{users?.users.map((person) => <tr key={person.id}><td><strong>{person.name}</strong><br /><span>{person.email}</span></td>
          <td>{dateTime(person.createdAt)}</td><td>{person.boards}</td><td><span className={`admin-badge ${person.blockedAt ? 'blocked' : ''}`}>{person.isAdmin ? 'Администратор' : person.blockedAt ? 'Заблокирован' : 'Обычный'}</span></td>
          <td>{person.isAdmin ? <span className="admin-muted">Аккаунт защищён</span> : <div className="admin-actions">
            <button className="btn-secondary" onClick={() => setLimitsUser(person)}>Лимиты и функции</button>
            <button className="btn-secondary" disabled={busy || loadingUsers} onClick={() => setAction({ kind: person.blockedAt ? 'unblock' : 'block', user: person })}>{person.blockedAt ? 'Разблокировать' : 'Блокировать'}</button>
            <button className="btn-danger" disabled={busy || loadingUsers} onClick={() => void openDelete(person)}>Удалить</button></div>}</td></tr>)}</tbody>
      </table></div>
      {!users ? <p>Загрузка…</p> : !users.users.length ? <p className="admin-empty">Пользователи не найдены.</p> : null}
      <div className="admin-pagination"><button className="btn-secondary" disabled={page <= 1 || loadingUsers} onClick={() => setPage((n) => n - 1)}>Назад</button>
        <span>Страница {page} из {Math.max(1, Math.ceil((users?.total ?? 0) / 25))}</span>
        <button className="btn-secondary" disabled={!users || page * 25 >= users.total || loadingUsers} onClick={() => setPage((n) => n + 1)}>Далее</button></div>
    </section>
    {limitsUser && (
      <AccountLimits key={limitsUser.id} user={limitsUser} onClose={() => setLimitsUser(undefined)} />
    )}
    {action && <ConfirmAction key={`${action.kind}:${action.user.id}`} action={action} busy={busy} onClose={() => setAction(null)} onConfirm={(email) => void confirm(email)} />}
  </div></main>;
}
