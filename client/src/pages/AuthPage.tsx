import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useAuthStore } from '../store/auth';
import { login, register } from '../api/auth';
import { getErrorMessage } from '../api/client';
import { toast } from '../components/Toasts';
import { Brand, IdeaSketch } from '../components/Brand';
import './Auth.css';

export function AuthPage({ signup = false }: { signup?: boolean }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const setAuth = useAuthStore((s) => s.setAuth);
  const from = (location.state as { from?: string })?.from || '/';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (signup && !name.trim()) return setError('Введите имя');
    if (signup && password.length < 8) return setError('Пароль должен быть не короче 8 символов');
    setError('');
    setSubmitting(true);
    try {
      const session = signup
        ? await register(email.trim(), password, name.trim())
        : await login(email.trim(), password);
      setAuth(session.user, session.accessToken);
      toast.success(`Добро пожаловать, ${session.user.name}!`);
      navigate(from, { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return <main className="auth-page">
    <div className="auth-frame">
      <section className="auth-intro">
        <Brand />
        <div className="auth-copy">
          <h2>Пространство<br/>для <em>ваших идей</em></h2>
          <p>Рисуйте, объясняйте и работайте вместе на одной онлайн-доске.</p>
        </div>
        <IdeaSketch />
      </section>
      <section className="auth-form">
        <form onSubmit={handleSubmit} aria-busy={submitting}>
          <div className="auth-heading">
            <h1>{signup ? 'Регистрация' : 'Вход в аккаунт'}</h1>
            <p>{signup ? 'Создайте аккаунт, чтобы сохранять доски.' : 'Войдите, чтобы продолжить работу с досками.'}</p>
          </div>
          {error && <div role="alert" className="form-error">{error}</div>}
          {signup && <label>Имя
            <input name="name" autoComplete="name" required maxLength={100} placeholder="Как к вам обращаться?"
              value={name} onChange={(e) => setName(e.target.value)} disabled={submitting} />
          </label>}
          <label>Электронная почта
            <input type="email" name="email" placeholder="name@example.com" value={email} autoComplete="email"
              onChange={(e) => setEmail(e.target.value)} required disabled={submitting} />
          </label>
          <div>
            <label htmlFor="password">Пароль</label>
            <div className="password-field">
              <input id="password" name="password" type={showPassword ? 'text' : 'password'}
                autoComplete={signup ? 'new-password' : 'current-password'} placeholder={signup ? 'Минимум 8 символов' : 'Введите пароль'}
                required minLength={signup ? 8 : undefined} maxLength={signup ? 100 : undefined} disabled={submitting}
                value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" className="icon-btn" onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}>
                {showPassword ? <EyeOff size={19}/> : <Eye size={19}/>}
              </button>
            </div>
          </div>
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? <><span className="spinner" />{signup ? 'Создаём аккаунт…' : 'Входим…'}</>
              : <>{signup ? 'Создать аккаунт' : 'Войти'}<ArrowRight size={18}/></>}
          </button>
          <p className="auth-switch">{signup ? 'Уже есть аккаунт?' : 'Нет аккаунта?'}{' '}
            <Link to={signup ? '/login' : '/register'} state={{ from }}>{signup ? 'Войти' : 'Зарегистрироваться'}</Link>
          </p>
        </form>
      </section>
    </div>
  </main>;
}
