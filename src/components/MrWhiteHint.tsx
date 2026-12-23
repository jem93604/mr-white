import { tapLight } from '../haptics';
import { playTap } from '../sound';

interface MrWhiteHintProps {
  hint: string;
  category?: string | null;
  revealed: boolean;
  onToggle: () => void;
  testIdPrefix?: string;
}

/**
 * Private tap-to-reveal clue panel rendered exclusively for Mr. White when
 * the host has enabled Mr. White hints.
 */
export function MrWhiteHint({
  hint,
  category,
  revealed,
  onToggle,
  testIdPrefix = 'mrwhite-hint',
}: MrWhiteHintProps) {
  const handleClick = () => {
    playTap();
    void tapLight();
    onToggle();
  };

  return (
    <div className="mrwhite-hint">
      <button
        type="button"
        className={`mrwhite-hint__btn ${revealed ? 'is-open' : ''}`}
        aria-expanded={revealed}
        onClick={handleClick}
        data-testid={`${testIdPrefix}-toggle-btn`}
      >
        <span aria-hidden="true">{revealed ? '🙈' : '💡'}</span>
        {revealed ? 'Hide secret hint' : 'Tap for secret hint'}
      </button>

      {revealed && (
        <div
          className="mrwhite-hint__box"
          role="note"
          aria-label="Mr. White secret hint"
          data-testid={`${testIdPrefix}-box`}
        >
          <div className="mrwhite-hint__meta">
            <span className="mrwhite-hint__tag">Only you see this</span>
            {category && <span className="mrwhite-hint__cat">{category}</span>}
          </div>
          <p className="mrwhite-hint__text" data-testid={`${testIdPrefix}-text`}>
            {hint}
          </p>
        </div>
      )}
    </div>
  );
}
