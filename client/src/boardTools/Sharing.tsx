import { useEffect, useState } from 'react';
import { Copy, Link2, UserRound, X } from 'lucide-react';
import { api, getErrorMessage } from '../api/client';
import type { BoardRole, MemberRole, Permissions } from '../../../server/src/services/accessPolicy';
import { useAuthStore } from '../store/auth';
import { getAccessToken } from '../api/client';
import { Dialog } from '../workspace/Dialog';
import { toast } from '../components/Toasts';

const roleLabels = {
  owner: 'Владелец',
  editor: 'Редактор',
  commenter: 'Комментатор',
  viewer: 'Просмотр',
  none: 'Нет доступа',
  legacy: 'По приглашению',
};
const rules = {
  export: 'Копирование, экспорт и скачивание',
  removeOthers: 'Удаление чужих объектов',
  timer: 'Запуск таймера',
  lock: 'Блокировка объектов',
  hideFrames: 'Скрытие фреймов',
  managePolls: 'Запуск и завершение голосований',
  vote: 'Участие в голосованиях',
};
const memberRoles = ['editor', 'commenter', 'viewer'] as const;
type Member = { role: MemberRole; user: { id: string; name: string; email: string } };
type ShareData = {
  role: BoardRole;
  permissions: Permissions;
  publicRole: 'none' | 'legacy' | MemberRole;
  inviteToken?: string;
  members: Member[];
  stats?: { invited: number; linkVisitors: number; linkSince: string };
};

export async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success('Скопировано');
  } catch {
    prompt('Скопируйте текст', value);
  }
}
export function Sharing({
  boardId,
  invite,
  onClose,
  onTemplate,
}: {
  boardId: string;
  invite?: string;
  onClose: () => void;
  onTemplate: () => void;
}) {
  const [tab, setTab] = useState('Поделиться'),
    [data, setData] = useState<ShareData>();
  const [query, setQuery] = useState(''),
    [role, setRole] = useState<MemberRole>('editor'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const url = '/workspace/' + boardId,
    params = { invite };
  const load = () => api.get<ShareData>(url + '/access', { params }).then((r) => setData(r.data));
  useEffect(() => {
    void load().catch((e) => setError(getErrorMessage(e)));
  }, [boardId, invite]);
  const change = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await load();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const shared =
    data?.inviteToken && data.publicRole !== 'none'
      ? new URL(
          (data.publicRole === 'viewer' ? '/view/' : '/join/') + data.inviteToken,
          location.origin
        ).href
      : '';
  const owner = data?.role === 'owner';
  const inviteMember = () =>
    void change(async () => {
      await api.put(url + '/members', { query, role }, { params });
      setQuery('');
      toast.success('Доступ предоставлен существующему аккаунту');
    });
  return (
    <Dialog title="Доступ к доске" className="share-dialog" onClose={onClose}>
      <nav className="ws-tabs">
        {['Поделиться', 'Настройки доступа', 'Встроить', 'Шаблон'].map((label) => (
          <button key={label} aria-pressed={tab === label} onClick={() => setTab(label)}>
            {label}
          </button>
        ))}
      </nav>
      {error && (
        <p role="alert" className="ws-error">
          {error}
        </p>
      )}
      {!data && !error && <p role="status">Загрузка доступа…</p>}
      {data && tab === 'Поделиться' && (
        <>
          {owner && (
            <form
              className="share-invite"
              onSubmit={(e) => {
                e.preventDefault();
                inviteMember();
              }}
            >
              <input
                aria-label="Введите почту или имя"
                placeholder="Введите почту или имя…"
                maxLength={254}
                required
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                aria-label="Роль участника"
                value={role}
                onChange={(e) => setRole(e.target.value as MemberRole)}
              >
                {memberRoles.map((v) => (
                  <option key={v} value={v}>
                    {roleLabels[v]}
                  </option>
                ))}
              </select>
              <button className="btn-primary" disabled={busy || !query.trim()}>
                Пригласить
              </button>
            </form>
          )}
          <p>Ваш доступ · {roleLabels[data.role]}</p>
          {owner && (
            <>
              {data.stats && (
                <dl className="share-stats">
                  <div>
                    <dt>Приглашено</dt>
                    <dd>{data.stats.invited}</dd>
                    <small>Действующие персональные приглашения. Отозванные исключены.</small>
                  </div>
                  {shared && (
                    <div>
                      <dt>Перешли по ссылке</dt>
                      <dd>{data.stats.linkVisitors}</dd>
                      <small>
                        Уникальные аккаунты по текущей ссылке с{' '}
                        {new Date(data.stats.linkSince).toLocaleDateString('ru-RU')}. Без анонимных
                        визитов и открытий владельцем.
                      </small>
                    </div>
                  )}
                </dl>
              )}
              <section className="share-members" aria-label="Персональный доступ">
                <h3>Участники</h3>
                {data.members.map((member) => (
                  <div className="share-member" key={member.user.id}>
                    <div className="profile-avatar" aria-hidden>
                      {member.user.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div>
                      <strong>{member.user.name}</strong>
                      <small>{member.user.email}</small>
                    </div>
                    <select
                      aria-label={'Роль ' + member.user.name}
                      disabled={busy}
                      value={member.role}
                      onChange={(e) =>
                        void change(() =>
                          api.put(
                            url + '/members',
                            { query: member.user.id, role: e.target.value },
                            { params }
                          )
                        )
                      }
                    >
                      {memberRoles.map((v) => (
                        <option key={v} value={v}>
                          {roleLabels[v]}
                        </option>
                      ))}
                    </select>
                    <button
                      className="icon-btn"
                      aria-label={'Отозвать доступ ' + member.user.name}
                      disabled={busy}
                      onClick={() =>
                        void change(() =>
                          api.delete(url + '/members/' + member.user.id, { params })
                        )
                      }
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </section>
              <label className="ws-field">
                Доступ по публичной ссылке
                <select
                  value={data.publicRole}
                  disabled={busy}
                  onChange={(e) =>
                    void change(() =>
                      api.patch(url + '/access', { publicRole: e.target.value }, { params })
                    )
                  }
                >
                  {data.publicRole === 'legacy' && (
                    <option value="legacy" disabled>
                      Существующие приглашения
                    </option>
                  )}
                  <option value="none">Нет доступа</option>
                  {memberRoles.map((v) => (
                    <option key={v} value={v}>
                      {roleLabels[v]}
                    </option>
                  ))}
                </select>
              </label>
              {shared && (
                <div className="share-link">
                  <input readOnly value={shared} aria-label="Ссылка на доску" />
                  <button className="btn-secondary" onClick={() => void copyText(shared)}>
                    <Copy size={16} />
                    Копировать
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {data && tab === 'Настройки доступа' && (
        <div className="share-rules">
          {Object.entries(rules).map(([key, label]) => (
            <label className="ws-field" key={key}>
              {label}
              <select
                value={data.permissions[key as keyof Permissions]}
                disabled={!owner || busy}
                onChange={(e) =>
                  void change(() =>
                    api.patch(
                      url + '/access',
                      { permissions: { ...data.permissions, [key]: e.target.value } },
                      { params }
                    )
                  )
                }
              >
                {(['owner', ...memberRoles] as const).map((v) => (
                  <option key={v} value={v}>
                    {roleLabels[v]}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      {data && tab === 'Встроить' && (
        <div className="share-rules">
          {data.publicRole === 'viewer' && shared ? (
            <>
              <textarea
                readOnly
                value={
                  '<iframe title="ViNee" src="' +
                  shared +
                  '" width="960" height="600" loading="lazy"></iframe>'
                }
              />
              <button
                className="btn-secondary"
                onClick={() =>
                  void copyText(
                    '<iframe title="ViNee" src="' +
                      shared +
                      '" width="960" height="600" loading="lazy"></iframe>'
                  )
                }
              >
                <Link2 size={16} />
                Копировать код
              </button>
            </>
          ) : (
            <p>Для встраивания включите публичный просмотр доски.</p>
          )}
        </div>
      )}
      {data && tab === 'Шаблон' && (
        <div className="share-rules">
          <p>
            Сохраните редактируемый шаблон для импорта в другую доску. Доступ и приглашения в файл
            не входят.
          </p>
          <button className="btn-secondary" onClick={onTemplate}>
            Сохранить шаблон
          </button>
        </div>
      )}
    </Dialog>
  );
}

export function Profile() {
  const user = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(false),
    [name, setName] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (!user) return null;
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const data = (await api.patch<{ name: string }>('/auth/me', { name })).data;
      const token = getAccessToken();
      if (token) useAuthStore.getState().setAuth({ ...user, name: data.name }, token);
      setOpen(false);
      toast.success('Имя сохранено');
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        className="profile-avatar"
        aria-label="Изменить имя"
        title={user.name}
        onClick={() => {
          setName(user.name);
          setOpen(true);
        }}
      >
        {user.name[0]?.toUpperCase() || <UserRound size={17} />}
      </button>
      {open && (
        <Dialog
          title="Изменить имя"
          onClose={() => setOpen(false)}
          busy={busy}
          footer={
            <button
              className="btn-primary"
              disabled={busy || !name.trim()}
              onClick={() => void save()}
            >
              Сохранить
            </button>
          }
        >
          <label className="ws-field">
            Имя
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </label>
          {error && <p role="alert">{error}</p>}
        </Dialog>
      )}
    </>
  );
}
