'use client';

import type { Quad } from '@/lib/autocard/geometry';
import type { DetectedCard } from '@/lib/gradecam/multi/detect-multi';

interface Props {
  cards: DetectedCard[];
  ghostFrontQuads?: Quad[];
  frameWidth: number;
  frameHeight: number;
  side: 'front' | 'back';
}

export function MultiCardOutlines({
  cards,
  ghostFrontQuads,
  frameWidth: w,
  frameHeight: h,
  side,
}: Props) {
  if (w <= 0 || h <= 0) return null;

  const color = side === 'front' ? '#22c55e' : '#38bdf8';
  const strokeW = Math.max(3, Math.round(Math.min(w, h) * 0.0045));
  const badgeR = Math.max(16, Math.round(Math.min(w, h) * 0.024));
  const fontSize = Math.max(14, Math.round(badgeR * 0.95));

  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none"
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {/* During Step 2 (Backs), draw faint ghost outlines of where Fronts #1..N were captured */}
      {side === 'back' &&
        ghostFrontQuads?.map((q, idx) => {
          const pts = q.map((p) => `${p.x},${p.y}`).join(' ');
          const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
          const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
          return (
            <g key={`ghost-${idx}`} opacity={0.45}>
              <polygon
                points={pts}
                fill="none"
                stroke="#34d399"
                strokeWidth={Math.max(2, strokeW * 0.7)}
                strokeDasharray={`${strokeW * 3} ${strokeW * 2.5}`}
              />
              <text
                x={cx}
                y={cy}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={fontSize * 0.9}
                fill="#6ee7b7"
                fontWeight="800"
              >
                F{idx + 1}
              </text>
            </g>
          );
        })}

      {/* Live detected angled card quads */}
      {cards.map((card, i) => {
        const q = card.quad;
        const pts = q.map((p) => `${p.x},${p.y}`).join(' ');
        const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
        const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
        const topMidX = (q[0].x + q[1].x) / 2;
        const topMidY = (q[0].y + q[1].y) / 2;

        return (
          <g key={i}>
            <polygon
              points={pts}
              fill={side === 'front' ? 'rgba(34,197,94,0.14)' : 'rgba(56,189,248,0.14)'}
              stroke={color}
              strokeWidth={strokeW}
              strokeLinejoin="round"
            />
            {/* Highlight top short edge so user sees detected card orientation */}
            <line
              x1={q[0].x}
              y1={q[0].y}
              x2={q[1].x}
              y2={q[1].y}
              stroke="#facc15"
              strokeWidth={strokeW * 1.35}
              strokeLinecap="round"
            />
            <circle cx={cx} cy={cy} r={badgeR} fill={color} />
            <text
              x={cx}
              y={cy}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fontSize}
              fill="#020617"
              fontWeight="900"
              fontFamily="system-ui, sans-serif"
            >
              {i + 1}
            </text>
            {Math.abs(card.angleDeg) >= 3 && (
              <g>
                <rect
                  x={topMidX - badgeR * 1.25}
                  y={topMidY - badgeR * 0.75}
                  width={badgeR * 2.5}
                  height={badgeR * 1.3}
                  rx={6}
                  fill="rgba(2,6,23,0.82)"
                />
                <text
                  x={topMidX}
                  y={topMidY - badgeR * 0.1}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={Math.round(fontSize * 0.75)}
                  fill="#fde047"
                  fontWeight="800"
                  fontFamily="system-ui, sans-serif"
                >
                  {card.angleDeg > 0 ? `+${card.angleDeg}°` : `${card.angleDeg}°`}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}
