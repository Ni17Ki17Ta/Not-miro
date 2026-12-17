import { ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../store/auth';

export function AdminLink() {
  const admin = useAuthStore((s) => s.user?.isAdmin);
  return admin ? <Link to="/admin" className="btn-secondary admin-link" aria-label="Управление сайтом" title="Управление сайтом">
    <ShieldCheck size={18}/><span>Управление сайтом</span>
  </Link> : null;
}
