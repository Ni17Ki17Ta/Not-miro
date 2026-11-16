import { useEffect, useRef } from 'react';
import { api, API_URL, getAccessToken } from '../api/client';
import { useAuthStore } from '../store/auth';

let visitSentAt = 0;
let tabId: string | undefined;
const IDLE_MS = 5 * 60_000;

export function useSiteActivity() {
  const userId = useAuthStore((s) => s.user?.id);
  const lastActivity = useRef(Date.now());
  const leaving = useRef<{ userId: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => {
    const note = () => { lastActivity.current = Date.now(); };
    const visit = () => {
      if (document.hidden || Date.now() - lastActivity.current > IDLE_MS || Date.now() - visitSentAt < 60_000) return;
      // Respect the browser's privacy preference. Presence is operational, not browsing history.
      if (navigator.doNotTrack === '1' || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
      visitSentAt = Date.now();
      void api.post('/analytics/visit').catch(() => { visitSentAt = 0; });
    };
    const visible = () => { if (!document.hidden) { note(); visit(); } };
    window.addEventListener('pointerdown', note, { passive: true });
    window.addEventListener('pointermove', note, { passive: true });
    window.addEventListener('keydown', note);
    window.addEventListener('scroll', note, { passive: true });
    document.addEventListener('visibilitychange', visible);
    visit();
    const timer = setInterval(visit, 30_000);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pointerdown', note); window.removeEventListener('pointermove', note);
      window.removeEventListener('keydown', note); window.removeEventListener('scroll', note);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    if (leaving.current?.userId === userId) { clearTimeout(leaving.current.timer); leaving.current = null; }
    tabId ??= crypto.randomUUID();
    const currentTab = tabId;
    const initialToken = getAccessToken();
    let lastHeartbeat = 0;
    const leave = () => {
      lastHeartbeat = 0;
      const token = useAuthStore.getState().user?.id === userId ? getAccessToken() : initialToken;
      if (!token) return;
      void fetch(`${API_URL}/api/analytics/presence`, { method: 'DELETE', credentials: 'include', keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ tabId: currentTab }) }).catch(() => {});
    };
    const beat = () => {
      if (document.hidden || Date.now() - lastActivity.current > IDLE_MS) { if (lastHeartbeat) leave(); return; }
      if (Date.now() - lastHeartbeat < 25_000) return;
      lastHeartbeat = Date.now();
      void api.post('/analytics/presence', { tabId: currentTab }).catch(() => {});
    };
    const visible = () => { if (document.hidden) leave(); else { lastActivity.current = Date.now(); beat(); } };
    beat();
    const timer = setInterval(beat, 30_000);
    window.addEventListener('pagehide', leave); document.addEventListener('visibilitychange', visible);
    window.addEventListener('pointerdown', beat); window.addEventListener('keydown', beat);
    return () => {
      clearInterval(timer); window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pointerdown', beat); window.removeEventListener('keydown', beat);
      leaving.current = { userId, timer: setTimeout(leave, 0) };
    };
  }, [userId]);
}
