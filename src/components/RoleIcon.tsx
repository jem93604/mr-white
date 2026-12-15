import type { Role } from '../logic/types';
import { ROLE_ICON } from '../assets';

export function RoleIcon({ role, className = '' }: { role: Role; className?: string }) {
  return <img className={`role-icon ${className}`} src={ROLE_ICON[role]} alt="" draggable={false} />;
}
