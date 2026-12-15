import { avatarColor, initialOf } from '../logic/players';
import { crown as crownUrl } from '../assets';

interface AvatarProps {
  name: string;
  /** Position in the saved roster — decides the stable color. */
  rosterIndex: number;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  /** Show the little crown (podium 1st place). */
  crowned?: boolean;
  className?: string;
}

/** Colored circle with the player's first letter. Decorative: names are always shown next to it. */
export function Avatar({ name, rosterIndex, size = 'md', crowned = false, className = '' }: AvatarProps) {
  return (
    <span className={`avatar-wrap ${className}`}>
      <span
        className={`avatar avatar--${size}`}
        style={{ background: avatarColor(rosterIndex) }}
        aria-hidden="true"
      >
        {initialOf(name)}
      </span>
      {crowned && <img className="avatar__crown" src={crownUrl} alt="" draggable={false} />}
    </span>
  );
}
