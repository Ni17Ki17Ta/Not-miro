import { Link } from 'react-router-dom';
import { useAuthStore } from '../store/auth';

export function AdminLink() {
  const admin = useAuthStore((s) => s.user?.isAdmin);
  return admin ? <Link to="/admin" className="btn-secondary" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>Управление сайтом</Link> : null;
}
