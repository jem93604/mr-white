import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { tapLight } from '../haptics';

export type ButtonVariant = 'primary' | 'secondary' | 'coral' | 'mint' | 'white' | 'ghost';

interface GameButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  variant?: ButtonVariant;
  size?: 'lg' | 'md' | 'sm';
  /** Stretch to the full width of the container. */
  full?: boolean;
  /**
   * Looks unavailable but stays tappable so the caller can answer with a
   * shake (invalid actions must shake instead of silently doing nothing).
   */
  inactive?: boolean;
  shaking?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Chunky 3D "pressable" button. Every active press plays a light haptic tap
 * (silently ignored in browsers).
 */
export function GameButton({
  variant = 'primary',
  size = 'lg',
  full = false,
  inactive = false,
  shaking = false,
  className = '',
  onClick,
  type = 'button',
  children,
  ...rest
}: GameButtonProps) {
  const classes = [
    'btn',
    `btn--${variant}`,
    `btn--${size}`,
    full ? 'btn--full' : '',
    inactive ? 'btn--inactive' : '',
    shaking ? 'shake' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      aria-disabled={inactive || undefined}
      onClick={(event) => {
        if (!inactive) void tapLight();
        onClick?.(event);
      }}
      {...rest}
    >
      {children}
    </button>
  );
}
