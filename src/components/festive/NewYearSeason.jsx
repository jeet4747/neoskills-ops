import { useEffect, useId, useState } from 'react';
import { isNewYearPeriod } from '../../utils/festive';

const BALLOON_PALETTE = [
  { main: '#e11d48', light: '#fda4af', dark: '#881337', text: '#ffffff' }, // Crimson Red
  { main: '#d97706', light: '#fde68a', dark: '#92400e', text: '#ffffff' }, // Gold Amber
  { main: '#0284c7', light: '#7dd3fc', dark: '#075985', text: '#ffffff' }, // Royal Sky
  { main: '#059669', light: '#6ee7b7', dark: '#065f46', text: '#ffffff' }, // Emerald Green
  { main: '#7c3aed', light: '#c4b5fd', dark: '#4c1d95', text: '#ffffff' }, // Violet
];

const FLIGHT_BALLOONS = [
  { left: '5%', delay: '0s', duration: '8.4s', size: 78, year: '2026', palette: 2, sway: '22px', tilt: '-5deg' },
  { left: '14%', delay: '0.6s', duration: '7.9s', size: 64, year: null, palette: 0, sway: '-18px', tilt: '4deg' },
  { left: '22%', delay: '0.25s', duration: '8.8s', size: 84, year: '2027', palette: 1, sway: '26px', tilt: '-4deg' },
  { left: '33%', delay: '1.1s', duration: '8.1s', size: 62, year: null, palette: 3, sway: '-22px', tilt: '6deg' },
  { left: '42%', delay: '0.4s', duration: '8.6s', size: 80, year: '2026', palette: 0, sway: '16px', tilt: '-3deg' },
  { left: '53%', delay: '0.9s', duration: '8.3s', size: 86, year: '2027', palette: 2, sway: '-20px', tilt: '5deg' },
  { left: '64%', delay: '0.15s', duration: '7.8s', size: 66, year: null, palette: 4, sway: '24px', tilt: '-5deg' },
  { left: '72%', delay: '1.3s', duration: '8.7s', size: 82, year: '2027', palette: 0, sway: '-18px', tilt: '4deg' },
  { left: '81%', delay: '0.5s', duration: '8.2s', size: 76, year: '2026', palette: 3, sway: '20px', tilt: '-6deg' },
  { left: '89%', delay: '1.0s', duration: '7.7s', size: 62, year: null, palette: 1, sway: '-16px', tilt: '5deg' },
  { left: '10%', delay: '2.1s', duration: '7.5s', size: 74, year: '2027', palette: 4, sway: '18px', tilt: '4deg' },
  { left: '48%', delay: '2.3s', duration: '7.4s', size: 70, year: '2026', palette: 1, sway: '-14px', tilt: '-4deg' },
  { left: '76%', delay: '2.0s', duration: '7.6s', size: 68, year: null, palette: 2, sway: '22px', tilt: '5deg' },
  { left: '28%', delay: '2.5s', duration: '7.2s', size: 72, year: '2027', palette: 3, sway: '-20px', tilt: '-5deg' },
];

const HERO_BALLOONS = [
  { left: '7%', delay: '0s', duration: '11s', size: 64, year: '2026', palette: 1, sway: '14px', tilt: '-4deg' },
  { left: '24%', delay: '3.2s', duration: '12.5s', size: 54, year: null, palette: 0, sway: '-12px', tilt: '5deg' },
  { left: '72%', delay: '1.4s', duration: '11.5s', size: 68, year: '2027', palette: 1, sway: '-16px', tilt: '4deg' },
  { left: '84%', delay: '4.8s', duration: '10.8s', size: 58, year: '2026', palette: 2, sway: '12px', tilt: '-5deg' },
  { left: '48%', delay: '6.2s', duration: '12s', size: 62, year: '2027', palette: 0, sway: '10px', tilt: '3deg' },
  { left: '14%', delay: '7.5s', duration: '11.2s', size: 50, year: null, palette: 3, sway: '-10px', tilt: '-3deg' },
];

const SPARKLES = Array.from({ length: 16 }, (_, i) => ({
  id: i,
  left: `${(i * 39 + 9) % 94 + 3}%`,
  top: `${(i * 27 + 11) % 82 + 6}%`,
  delay: `${(i % 8) * 0.28}s`,
  glyph: i % 3 === 0 ? '✦' : i % 3 === 1 ? '✨' : '✧',
}));

export function NewYearBalloon({ year, paletteIndex = 0, size = 72, className = '', style }) {
  const uid = useId().replace(/:/g, '');
  const p = BALLOON_PALETTE[paletteIndex % BALLOON_PALETTE.length];
  const height = Math.round(size * 1.56);

  return (
    <svg
      className={`newyear-balloon-svg ${className}`}
      style={{ width: `${size}px`, height: `${height}px`, ...style }}
      viewBox="0 0 84 132"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`nyg-${uid}`} cx="34%" cy="28%" r="68%">
          <stop offset="0%" stopColor={p.light} />
          <stop offset="52%" stopColor={p.main} />
          <stop offset="100%" stopColor={p.dark} />
        </radialGradient>
      </defs>
      {/* Curled ribbon string */}
      <path
        d="M42 93 C36 102, 48 110, 40 120 C36 125, 43 129, 41 131"
        fill="none"
        stroke="#fcd34d"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      {/* Balloon body */}
      <path
        d="M42 6 C21 6, 8 22, 8 44 C8 66, 25 83, 42 88 C59 83, 76 66, 76 44 C76 22, 63 6, 42 6 Z"
        fill={`url(#nyg-${uid})`}
        stroke="rgba(255,255,255,0.4)"
        strokeWidth="1.4"
      />
      {/* Gloss reflection */}
      <ellipse
        cx="27"
        cy="26"
        rx="7.5"
        ry="14"
        transform="rotate(-24 27 26)"
        fill="rgba(255,255,255,0.34)"
      />
      {/* Knot */}
      <path d="M37 88 L47 88 L44 94 L40 94 Z" fill={p.dark} />
      {/* Year badge inside balloon */}
      {year ? (
        <g>
          <rect
            x="16"
            y="36"
            width="52"
            height="23"
            rx="11.5"
            fill="rgba(15,23,42,0.28)"
            stroke="rgba(254,240,138,0.8)"
            strokeWidth="1.3"
          />
          <text
            x="42"
            y="52.5"
            textAnchor="middle"
            fontFamily="Georgia, 'Times New Roman', serif"
            fontSize="15.5"
            fontWeight="800"
            letterSpacing="0.8"
            fill={p.text}
          >
            {year}
          </text>
        </g>
      ) : (
        <text x="42" y="51" textAnchor="middle" fontSize="16" fill="rgba(255,255,255,0.85)">
          ✦
        </text>
      )}
    </svg>
  );
}

export function NewYearBannerCard({ compact = false, className = '' }) {
  return (
    <div
      className={`overflow-hidden rounded-2xl border border-amber-300/80 bg-white shadow-lg shadow-amber-950/15 ${
        compact ? 'p-1.5' : 'p-2 sm:p-2.5'
      } ${className}`}
    >
      <img
        src="/new-year-banner.jpg"
        alt="Happy New Year"
        className="block w-full h-auto rounded-xl object-contain"
      />
      <div
        className={`flex items-center justify-center gap-2 font-semibold tracking-wider text-amber-800 ${
          compact ? 'pt-1 text-[10px]' : 'pt-1.5 text-xs'
        }`}
      >
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">2026</span>
        <span className="text-rose-600">→</span>
        <span className="rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 px-2.5 py-0.5 font-bold text-amber-950 shadow-sm">
          2027
        </span>
      </div>
    </div>
  );
}

export function NewYearHeroBalloons() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {HERO_BALLOONS.map((b, i) => (
        <div
          key={i}
          className="newyear-ambient-balloon"
          style={{
            left: b.left,
            animationDelay: b.delay,
            animationDuration: b.duration,
            '--ny-sway': b.sway,
            '--ny-tilt': b.tilt,
          }}
        >
          <NewYearBalloon year={b.year} paletteIndex={b.palette} size={b.size} />
        </div>
      ))}
    </div>
  );
}

export default function NewYearSeason() {
  const [withinWindow, setWithinWindow] = useState(() => isNewYearPeriod());
  const [active, setActive] = useState(() => isNewYearPeriod());
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    const checkWindow = () => {
      const ok = isNewYearPeriod();
      setWithinWindow(ok);
      if (!ok) setActive(false);
    };
    const interval = window.setInterval(checkWindow, 30_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    function onReplay() {
      if (!isNewYearPeriod()) return;
      setWithinWindow(true);
      setRunId((n) => n + 1);
      setActive(true);
    }
    window.addEventListener('neoops:newyear-replay', onReplay);
    return () => window.removeEventListener('neoops:newyear-replay', onReplay);
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setTimeout(() => setActive(false), 9_600);
    return () => window.clearTimeout(timer);
  }, [active, runId]);

  if (!withinWindow || !active) return null;

  return (
    <div key={runId} className="newyear-opening-layer" aria-hidden="true">
      {/* Golden & festive sparkles */}
      <div className="newyear-sparkles">
        {SPARKLES.map((s) => (
          <span key={s.id} style={{ left: s.left, top: s.top, animationDelay: s.delay }}>
            {s.glyph}
          </span>
        ))}
      </div>

      {/* Happy New Year Banner */}
      <div className="newyear-banner-float lg:ml-32">
        <NewYearBannerCard className="w-[min(420px,86vw)]" />
      </div>

      {/* Flying 2026 & 2027 Balloons */}
      {FLIGHT_BALLOONS.map((b, i) => (
        <div
          key={i}
          className="newyear-flight-balloon"
          style={{
            left: b.left,
            animationDelay: b.delay,
            animationDuration: b.duration,
            '--ny-sway': b.sway,
            '--ny-tilt': b.tilt,
          }}
        >
          <NewYearBalloon year={b.year} paletteIndex={b.palette} size={b.size} />
        </div>
      ))}
    </div>
  );
}
