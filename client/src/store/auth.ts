import { create } from 'zustand';
import { setAccessToken, getAccessToken, refreshSession, subscribeSession } from '../api/client';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  accessToken: string | null;
  loading: boolean;
  bootChecked: boolean;
  setAuth: (user: User, accessToken: string) => void;
  clearAuth: () => void;
  setLoading: (v: boolean) => void;
  tryRestore: () => Promise<boolean>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: getAccessToken(),
  loading: true,
  bootChecked: false,

  setAuth: (user, token) => {
    setAccessToken(token);
    set({ user, accessToken: token, loading: false, bootChecked: true });
  },

  clearAuth: () => {
    setAccessToken(null);
    set({ user: null, accessToken: null, loading: false, bootChecked: true });
  },

  setLoading: (v) => set({ loading: v }),

  tryRestore: async () => {
    if (get().bootChecked) return !!get().accessToken;
    // Пробуем восстановить сессию через refresh-cookie.
    // Это должно завершиться ДО того, как PrivateRoute/PublicRoute примут решение.
    try {
      await refreshSession();
      return true;
    } catch {
      set({ loading: false, bootChecked: true });
      return !!get().accessToken;
    }
  },
}));

subscribeSession((session) => {
  useAuthStore.setState({ user: session?.user ?? null, accessToken: session?.accessToken ?? null,
    loading: false, bootChecked: true });
});
