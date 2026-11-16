import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import axios, { AxiosError, type AxiosResponse } from 'axios';
import { api, getAccessToken, refreshSession, setAccessToken } from '../api/client';
import { useAuthStore } from '../store/auth';

const session = { user: { id: 'user', name: 'Test', email: 'test@example.com' }, accessToken: 'fresh-token' };
const adapter = api.defaults.adapter;
beforeEach(() => {
  setAccessToken(null);
  useAuthStore.setState({ user: null, accessToken: null, bootChecked: false, loading: true });
});
afterEach(() => { vi.restoreAllMocks(); api.defaults.adapter = adapter; });

describe('session restoration', () => {
  it('uses the same-origin credentialed API once for duplicate boot calls and waits before routing', async () => {
    let resolve!: (response: AxiosResponse) => void;
    const post = vi.spyOn(axios, 'post').mockImplementation(() => new Promise((done) => { resolve = done; }));
    const first = useAuthStore.getState().tryRestore();
    const second = useAuthStore.getState().tryRestore();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/api/auth/refresh', {}, { withCredentials: true });
    expect(useAuthStore.getState().bootChecked).toBe(false);
    resolve({ data: session } as AxiosResponse);
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(useAuthStore.getState()).toMatchObject({ user: session.user, accessToken: session.accessToken, bootChecked: true });
    expect(getAccessToken()).toBe(session.accessToken);
  });
  it('does not resurrect a session if the user signs out during refresh', async () => {
    let resolve!: (response: AxiosResponse) => void;
    vi.spyOn(axios, 'post').mockImplementation(() => new Promise((done) => { resolve = done; }));
    const restoring = useAuthStore.getState().tryRestore();
    useAuthStore.getState().clearAuth();
    resolve({ data: session } as AxiosResponse);
    expect(await restoring).toBe(false);
    expect(getAccessToken()).toBe(null);
    expect(useAuthStore.getState().user).toBe(null);
  });
  it('rejects every waiting request when refresh fails instead of leaving a queue hanging', async () => {
    let reject!: (error: Error) => void;
    const post = vi.spyOn(axios, 'post').mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
    api.defaults.adapter = async (config) => {
      throw new AxiosError('Expired', '401', config, undefined, { status: 401 } as AxiosResponse);
    };
    const requests = Promise.allSettled([api.get('/boards/1'), api.get('/boards/2')]);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    reject(new AxiosError('No cookie', '401', undefined, undefined, { status: 401 } as AxiosResponse));
    expect((await requests).map((result) => result.status)).toEqual(['rejected', 'rejected']);
    expect(useAuthStore.getState()).toMatchObject({ user: null, accessToken: null, bootChecked: true });
  });
  it('retries parallel protected requests with one fresh token', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: session });
    api.defaults.adapter = async (config) => {
      if (config.headers.Authorization !== `Bearer ${session.accessToken}`) {
        throw new AxiosError('Expired', '401', config, undefined, { status: 401 } as AxiosResponse);
      }
      return { data: 'ok', status: 200, statusText: 'OK', config, headers: {} };
    };
    expect((await Promise.all([api.get('/boards/1'), api.get('/auth/me')])).map((r) => r.data)).toEqual(['ok', 'ok']);
    expect(post).toHaveBeenCalledTimes(1);
  });
  it('retries a delayed old-token 401 without starting another refresh', async () => {
    setAccessToken('old-token');
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: session });
    let failSlow!: () => void;
    api.defaults.adapter = async (config) => {
      if (config.headers.Authorization === `Bearer ${session.accessToken}`) {
        return { data: 'ok', status: 200, statusText: 'OK', config, headers: {} };
      }
      const error = new AxiosError('Expired', '401', config, undefined, { status: 401 } as AxiosResponse);
      if (config.url === '/slow') return new Promise((_, reject) => { failSlow = () => reject(error); });
      throw error;
    };
    const slow = api.get('/slow');
    await vi.waitFor(() => expect(failSlow).toBeTypeOf('function'));
    await api.get('/fast');
    failSlow();
    expect((await slow).data).toBe('ok');
    expect(post).toHaveBeenCalledTimes(1);
  });
  it('returns the identical in-flight refresh promise', async () => {
    vi.spyOn(axios, 'post').mockResolvedValue({ data: session });
    const first = refreshSession();
    expect(refreshSession()).toBe(first);
    await first;
  });
  it.each([['ACCOUNT_BLOCKED', 403], ['SESSION_REVOKED', 401], ['ACCOUNT_DELETED', 401]])('clears the active session for %s without refreshing it', async (code, status) => {
    useAuthStore.getState().setAuth(session.user, session.accessToken);
    const post = vi.spyOn(axios, 'post');
    api.defaults.adapter = async (config) => {
      throw new AxiosError('Access revoked', String(status), config, undefined, { status, data: { code } } as AxiosResponse);
    };
    await expect(api.get('/boards')).rejects.toBeInstanceOf(AxiosError);
    expect(getAccessToken()).toBe(null);
    expect(useAuthStore.getState().user).toBe(null);
    expect(post).not.toHaveBeenCalled();
  });
  it.each([['USER_NOT_FOUND', 404], ['ADMIN_REQUIRED', 403]])('keeps authentication when an operation returns %s', async (code, status) => {
    useAuthStore.getState().setAuth(session.user, session.accessToken);
    api.defaults.adapter = async (config) => {
      throw new AxiosError('Operation denied', String(status), config, undefined, { status, data: { code } } as AxiosResponse);
    };
    await expect(api.get('/admin/users/other')).rejects.toBeInstanceOf(AxiosError);
    expect(getAccessToken()).toBe(session.accessToken);
    expect(useAuthStore.getState().user).toEqual(session.user);
  });
});
