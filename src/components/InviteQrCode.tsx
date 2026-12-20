import { useId, useMemo } from 'react';
import QRCode from 'qrcode';

interface InviteQrCodeProps {
  url: string;
  size?: number;
}

const QUIET_ZONE = 2;
const CORNER_RADIUS = 0.4;
const CONNECT_BLEED = 0.025;

// Signature role-palette eyes tuned dark enough for high contrast on cream (#fff6e5).
const FINDER_COLORS = [
  { eye: '#5034c9', ring: '#0b0919', label: 'violet' }, // Mr. White
  { eye: '#c4234b', ring: '#0b0919', label: 'coral' }, // Undercover
  { eye: '#0d7a50', ring: '#0b0919', label: 'emerald' }, // Civilian
] as const;

interface QrGeometry {
  moduleCount: number;
  total: number;
  dataPath: string;
  centerX: number;
  centerY: number;
  badgeRadius: number;
  finders: Array<{ x: number; y: number; eye: string; ring: string }>;
}

function isFinderModule(row: number, col: number, count: number): boolean {
  const inTop = row < 7;
  const inBottom = row >= count - 7;
  const inLeft = col < 7;
  const inRight = col >= count - 7;
  return (inTop && inLeft) || (inTop && inRight) || (inBottom && inLeft);
}

function roundedCellPath(
  x: number,
  y: number,
  up: boolean,
  down: boolean,
  leftNeighbor: boolean,
  rightNeighbor: boolean,
): string {
  const roundTL = !up && !leftNeighbor;
  const roundTR = !up && !rightNeighbor;
  const roundBR = !down && !rightNeighbor;
  const roundBL = !down && !leftNeighbor;

  const left = leftNeighbor ? x - CONNECT_BLEED : x;
  const right = rightNeighbor ? x + 1 + CONNECT_BLEED : x + 1;
  const top = up ? y - CONNECT_BLEED : y;
  const bottom = down ? y + 1 + CONNECT_BLEED : y + 1;
  const r = CORNER_RADIUS;

  const parts = [`M${left + (roundTL ? r : 0)} ${top}`];
  parts.push(`H${right - (roundTR ? r : 0)}`);
  if (roundTR) parts.push(`A${r} ${r} 0 0 1 ${right} ${top + r}`);
  parts.push(`V${bottom - (roundBR ? r : 0)}`);
  if (roundBR) parts.push(`A${r} ${r} 0 0 1 ${right - r} ${bottom}`);
  parts.push(`H${left + (roundBL ? r : 0)}`);
  if (roundBL) parts.push(`A${r} ${r} 0 0 1 ${left} ${bottom - r}`);
  parts.push(`V${top + (roundTL ? r : 0)}`);
  if (roundTL) parts.push(`A${r} ${r} 0 0 1 ${left + r} ${top}`);
  parts.push('Z');
  return parts.join('');
}

function buildQrGeometry(url: string): QrGeometry | null {
  try {
    const qr = QRCode.create(url, { errorCorrectionLevel: 'Q' });
    const count = qr.modules.size;
    const center = count / 2;
    const badgeRadius = count >= 33 ? 3.85 : 3.35;
    const maskRadius = badgeRadius + 0.15;

    const isMasked = (row: number, col: number): boolean => {
      if (row < 0 || col < 0 || row >= count || col >= count) return false;
      if (isFinderModule(row, col, count)) return false;
      const dx = col + 0.5 - center;
      const dy = row + 0.5 - center;
      if (Math.hypot(dx, dy) < maskRadius) return false;
      return Boolean(qr.modules.get(row, col));
    };

    const paths: string[] = [];
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (!isMasked(row, col)) continue;
        const up = isMasked(row - 1, col);
        const down = isMasked(row + 1, col);
        const left = isMasked(row, col - 1);
        const right = isMasked(row, col + 1);

        paths.push(
          roundedCellPath(col + QUIET_ZONE, row + QUIET_ZONE, up, down, left, right),
        );
      }
    }

    return {
      moduleCount: count,
      total: count + QUIET_ZONE * 2,
      dataPath: paths.join(''),
      centerX: center + QUIET_ZONE,
      centerY: center + QUIET_ZONE,
      badgeRadius,
      finders: [
        { x: QUIET_ZONE, y: QUIET_ZONE, eye: FINDER_COLORS[0].eye, ring: FINDER_COLORS[0].ring },
        {
          x: count - 7 + QUIET_ZONE,
          y: QUIET_ZONE,
          eye: FINDER_COLORS[1].eye,
          ring: FINDER_COLORS[1].ring,
        },
        {
          x: QUIET_ZONE,
          y: count - 7 + QUIET_ZONE,
          eye: FINDER_COLORS[2].eye,
          ring: FINDER_COLORS[2].ring,
        },
      ],
    };
  } catch {
    return null;
  }
}

export function InviteQrCode({ url, size = 208 }: InviteQrCodeProps) {
  const gradientId = useId();
  const geometry = useMemo(() => (url ? buildQrGeometry(url) : null), [url]);

  if (!geometry || !url) return null;

  const { total, dataPath, centerX, centerY, badgeRadius, finders } = geometry;
  // Scale the circular card-back medallion from card-back.svg's r=72 space.
  const medalScale = (badgeRadius - 0.35) / 76;

  return (
    <div className="online-qr" data-testid="online-invite-qr">
      <svg
        className="online-qr__sparkle online-qr__sparkle--tr"
        viewBox="0 0 24 24"
        width={22}
        height={22}
        aria-hidden="true"
      >
        <path
          d="M12 2 Q14.4 9.6 22 12 Q14.4 14.4 12 22 Q9.6 14.4 2 12 Q9.6 9.6 12 2 Z"
          fill="#ffc93c"
          stroke="#0b0919"
          strokeWidth={2.6}
          strokeLinejoin="round"
        />
      </svg>
      <svg
        className="online-qr__sparkle online-qr__sparkle--bl"
        viewBox="0 0 24 24"
        width={17}
        height={17}
        aria-hidden="true"
      >
        <path
          d="M12 2 Q14.4 9.6 22 12 Q14.4 14.4 12 22 Q9.6 14.4 2 12 Q9.6 9.6 12 2 Z"
          fill="#b9aefa"
          stroke="#0b0919"
          strokeWidth={2.8}
          strokeLinejoin="round"
        />
      </svg>

      <div className="online-qr__frame">
        <svg
          className="online-qr__img"
          viewBox={`0 0 ${total} ${total}`}
          width={size}
          height={size}
          role="img"
          aria-label="QR code to join this room"
          shapeRendering="geometricPrecision"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#0b0919" />
              <stop offset="52%" stopColor="#352072" />
              <stop offset="100%" stopColor="#14102b" />
            </linearGradient>
          </defs>

          {/* Warm cream quiet zone */}
          <rect x={0} y={0} width={total} height={total} fill="#fff6e5" />

          {/* Smart-rounded connected QR modules */}
          <path d={dataPath} fill={`url(#${gradientId})`} />

          {/* Role-coded jewel finder patterns */}
          {finders.map(({ x, y, eye, ring }) => (
            <g key={`${x}-${y}`}>
              <rect
                x={x + 0.5}
                y={y + 0.5}
                width={6}
                height={6}
                rx={1.8}
                fill="none"
                stroke={ring}
                strokeWidth={1}
              />
              <rect
                x={x + 2}
                y={y + 2}
                width={3}
                height={3}
                rx={0.95}
                fill={eye}
              />
              <rect
                x={x + 2.38}
                y={y + 2.38}
                width={1.15}
                height={0.55}
                rx={0.275}
                fill="#fff6e5"
                opacity={0.28}
              />
            </g>
          ))}

          {/* Card-back medallion in the center */}
          <g>
            <circle cx={centerX} cy={centerY} r={badgeRadius + 0.25} fill="#fff6e5" />
            <g transform={`translate(${centerX}, ${centerY}) scale(${medalScale})`}>
              <circle cx={3} cy={5} r={72} fill="#0b0919" />
              <circle
                cx={0}
                cy={0}
                r={72}
                fill="#6c4cf1"
                stroke="#0b0919"
                strokeWidth={8}
              />
              <circle
                cx={0}
                cy={0}
                r={58}
                fill="#15122b"
                stroke="#b9aefa"
                strokeWidth={4}
              />
              <circle cx={0} cy={-64} r={3.5} fill="#ffc93c" />
              <circle cx={0} cy={64} r={3.5} fill="#ffc93c" />
              <circle cx={-64} cy={0} r={3.5} fill="#ffc93c" />
              <circle cx={64} cy={0} r={3.5} fill="#ffc93c" />
              <path
                d="M -18 -20 C -18 -47 18 -47 18 -20 C 18 -3 0 -1 0 7 L 0 9"
                fill="none"
                stroke="#0b0919"
                strokeWidth={24}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx={0} cy={36} r={14} fill="#0b0919" />
              <path
                d="M -18 -20 C -18 -47 18 -47 18 -20 C 18 -3 0 -1 0 7 L 0 9"
                fill="none"
                stroke="#ffc93c"
                strokeWidth={14}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx={0} cy={36} r={8.5} fill="#ffc93c" />
            </g>
          </g>
        </svg>
      </div>

      <span className="online-qr__caption">Scan to join</span>
    </div>
  );
}
