import { api } from './client';

export interface AdminUser { id: string; name: string; email: string; createdAt: string; blockedAt: string | null; isAdmin: boolean; boards: number }
export interface DailyStats { date: string; visits: number; newVisitors: number; registrations: number }
export interface Overview { users: number; boards: number; startedAt: string | null; series: DailyStats[] }
export interface Online { count: number; users: { id: string; name: string; email: string; tabs: number; lastActive: string }[]; activeWindowSeconds: number }
export interface UserPage { total: number; page: number; pageSize: number; users: AdminUser[] }
export interface DeletionPreview { id: string; name: string; email: string; boards: number }
export const overview = async () => (await api.get<Overview>('/admin/overview')).data;
export const online = async () => (await api.get<Online>('/admin/online')).data;
