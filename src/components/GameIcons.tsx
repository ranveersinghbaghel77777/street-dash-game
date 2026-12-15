import type { PowerUpKind } from '../game/types';

export function CoinSvg({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#92400E" />
      <circle cx="12" cy="12" r="9" fill="#FACC15" stroke="#B45309" strokeWidth="1.2" />
      <circle cx="12" cy="12" r="6" fill="#FEF08A" />
      <rect x="10.7" y="7.5" width="2.6" height="9" rx="1.2" fill="#D97706" />
      <path d="M7.5 7.5 A6.5 6.5 0 0 1 13 5.5" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" fill="none" opacity="0.8" />
    </svg>
  );
}

export function TrophySvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="M7 4h10v5a5 5 0 0 1-10 0V4Z"
        fill="#FACC15"
        stroke="#0F172A"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M7 6H4.5a1.5 1.5 0 0 0 0 3H7M17 6h2.5a1.5 1.5 0 0 1 0 3H17"
        stroke="#F59E0B"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M12 14v4M8.5 20h7" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function PowerUpSvg({ kind, className = 'w-6 h-6' }: { kind: PowerUpKind; className?: string }) {
  if (kind === 'magnet') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path
          d="M6 12a6 6 0 0 1 12 0v5h-3.5v-5a2.5 2.5 0 0 0-5 0v5H6v-5Z"
          fill="#F43F5E"
          stroke="#0F172A"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <rect x="6" y="15.5" width="3.5" height="3.5" rx="0.8" fill="#E2E8F0" stroke="#0F172A" strokeWidth="1.2" />
        <rect x="14.5" y="15.5" width="3.5" height="3.5" rx="0.8" fill="#E2E8F0" stroke="#0F172A" strokeWidth="1.2" />
      </svg>
    );
  }
  if (kind === 'coin2x') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <circle cx="9.5" cy="13.5" r="7" fill="#D97706" stroke="#0F172A" strokeWidth="1.6" />
        <circle cx="14.5" cy="10.5" r="7.5" fill="#FACC15" stroke="#0F172A" strokeWidth="1.6" />
        <circle cx="14.5" cy="10.5" r="5.2" fill="#FEF08A" />
        <text
          x="14.5"
          y="13.5"
          textAnchor="middle"
          fill="#92400E"
          fontSize="8.2"
          fontWeight="900"
          fontFamily="Bungee, Bricolage Grotesque, sans-serif"
        >
          2X
        </text>
      </svg>
    );
  }
  if (kind === 'surfer') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <g transform="rotate(-28 12 12)">
          <rect
            x="2.5"
            y="8.2"
            width="19"
            height="7.6"
            rx="3.8"
            fill="#06B6D4"
            stroke="#0F172A"
            strokeWidth="1.7"
          />
          <rect x="6" y="10.3" width="12" height="3.4" rx="1.7" fill="#EC4899" />
          <path d="M5 10.6h14" stroke="#E0F2FE" strokeWidth="1.2" strokeLinecap="round" />
        </g>
        <path d="M4.5 19.5h6M13.5 19.5h6" stroke="#67E8F9" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'super_shoes') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        {/* Bouncy gold coil spring under shoe */}
        <path
          d="M7 16.5 L16 17.8 L7.5 19.4 L16.5 20.8"
          fill="none"
          stroke="#FACC15"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Winged neon-emerald sneaker */}
        <path
          d="M5 13.5V7.5c0-.8.6-1.4 1.4-1.4h3.2c.6 0 1.1.3 1.4.8l1.6 2.6 4.7 1.1c1.3.3 2.2 1.4 2.2 2.7v1.2c0 .8-.7 1.5-1.5 1.5H6.5C5.7 16 5 15.3 5 14.5v-1Z"
          fill="#22C55E"
          stroke="#0F172A"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path d="M6.5 13.8h11.5" stroke="#FEF08A" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M3.2 8.2l2.6-1.2M2.8 10.6l2.8-.6" stroke="#86EFAC" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'shield') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path
          d="M12 3 19.5 6.5v5.8c0 4.2-3 7.2-7.5 8.7-4.5-1.5-7.5-4.5-7.5-8.7V6.5L12 3Z"
          fill="#38BDF8"
          stroke="#0F172A"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M12 5.5 16.8 7.8v4.3c0 2.9-1.9 5-4.8 6.1"
          fill="none"
          stroke="#E0F2FE"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (kind === 'score2x') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="9.5" fill="#FACC15" stroke="#0F172A" strokeWidth="1.8" />
        <text
          x="12"
          y="15.8"
          textAnchor="middle"
          fill="#0F172A"
          fontSize="10.5"
          fontWeight="800"
          fontFamily="Bricolage Grotesque, sans-serif"
        >
          2X
        </text>
      </svg>
    );
  }
  if (kind === 'pogo_stick') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M7 5h10" stroke="#FACC15" strokeWidth="2.8" strokeLinecap="round" />
        <path d="M12 5v10" stroke="#84CC16" strokeWidth="3" strokeLinecap="round" />
        <path d="M8.5 13h7" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
        <path
          d="M10 15.5 14 17.2 10 19 12 21"
          fill="none"
          stroke="#FACC15"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === 'mystery_box') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <rect
          x="3.5"
          y="3.5"
          width="17"
          height="17"
          rx="3.5"
          fill="#7E22CE"
          stroke="#FACC15"
          strokeWidth="2"
        />
        <text
          x="12"
          y="16.2"
          textAnchor="middle"
          fill="#FACC15"
          fontSize="13"
          fontWeight="900"
          fontFamily="Bungee, Bricolage Grotesque, sans-serif"
        >
          ?
        </text>
      </svg>
    );
  }
  if (kind === 'word_letter') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <rect
          x="3.5"
          y="3.5"
          width="17"
          height="17"
          rx="3.5"
          fill="#FACC15"
          stroke="#78350F"
          strokeWidth="2"
        />
        <text
          x="12"
          y="16"
          textAnchor="middle"
          fill="#422006"
          fontSize="12"
          fontWeight="900"
          fontFamily="Bungee, Bricolage Grotesque, sans-serif"
        >
          A
        </text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {/* Center harness bridge */}
      <rect x="8.5" y="7.5" width="7" height="4.5" rx="1.2" fill="#475569" stroke="#0F172A" strokeWidth="1.4" />
      {/* Twin rocket canisters */}
      <rect x="4.5" y="4" width="5.6" height="11.2" rx="2.6" fill="#FB923C" stroke="#0F172A" strokeWidth="1.6" />
      <rect x="13.9" y="4" width="5.6" height="11.2" rx="2.6" fill="#FB923C" stroke="#0F172A" strokeWidth="1.6" />
      {/* Metallic nose bands */}
      <rect x="5.4" y="6.2" width="3.8" height="2" rx="0.8" fill="#E2E8F0" />
      <rect x="14.8" y="6.2" width="3.8" height="2" rx="0.8" fill="#E2E8F0" />
      {/* Blazing dual rocket exhaust flames */}
      <path d="M5.4 15.6h3.8L7.3 21.6Z" fill="#F97316" />
      <path d="M6.3 15.6h2L7.3 19.6Z" fill="#FEF08A" />
      <path d="M14.8 15.6h3.8L16.7 21.6Z" fill="#F97316" />
      <path d="M15.7 15.6h2L16.7 19.6Z" fill="#FEF08A" />
    </svg>
  );
}

export function StreetDashLogo({ className = 'w-full max-w-[360px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 420 156"
      className={className}
      role="img"
      aria-label="Street Dash"
    >
      <defs>
        <linearGradient id="sd-street-fill" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#FFFBEB" />
          <stop offset="44%" stopColor="#FACC15" />
          <stop offset="100%" stopColor="#F97316" />
        </linearGradient>
        <linearGradient id="sd-dash-fill" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="50%" stopColor="#7DD3FC" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
        <linearGradient id="sd-plate-bg" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#1E2952" />
          <stop offset="52%" stopColor="#111936" />
          <stop offset="100%" stopColor="#090F24" />
        </linearGradient>
        <linearGradient id="sd-frame-bevel" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="35%" stopColor="#FB923C" />
          <stop offset="68%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#7DD3FC" />
        </linearGradient>
        <linearGradient id="sd-plate-sheen" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.14" />
          <stop offset="42%" stopColor="#FFFFFF" stopOpacity="0.03" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Unified subtle athletic tilt (-2.2 deg) so frame, trim, and wordmark align seamlessly */}
      <g transform="rotate(-2.2 210 78)">
        {/* Crisp 3D grounded drop shadow */}
        <polygon
          points="44,24 376,24 396,44 396,122 376,142 44,142 24,122 24,44"
          fill="#040814"
          opacity="0.92"
        />

        {/* Symmetrical chamfered outer emblem plate */}
        <polygon
          points="44,16 376,16 396,36 396,114 376,134 44,134 24,114 24,36"
          fill="url(#sd-plate-bg)"
          stroke="#060A15"
          strokeWidth="6"
          strokeLinejoin="round"
        />

        {/* Subtle diagonal metallic gloss sheen on upper plate */}
        <polygon
          points="45,19 375,19 393,37 393,66 27,92 27,37"
          fill="url(#sd-plate-sheen)"
        />

        {/* Continuous dual-tone gold-to-cyan outer accent frame */}
        <polygon
          points="46,21 374,21 391,38 391,112 374,129 46,129 29,112 29,38"
          fill="none"
          stroke="url(#sd-frame-bevel)"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />

        {/* Crisp inner hairline framing groove */}
        <polygon
          points="50,26 370,26 385,41 385,109 370,124 50,124 35,109 35,41"
          fill="none"
          stroke="rgba(148, 163, 184, 0.24)"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />

        {/* Balanced compact kinetic wing accents aligned cleanly on left & right flanks */}
        <polygon points="4,54 22,54 18,64 0,64" fill="#FACC15" stroke="#060A15" strokeWidth="2.2" strokeLinejoin="round" />
        <polygon points="9,72 22,72 19,81 6,81" fill="#38BDF8" stroke="#060A15" strokeWidth="2.2" strokeLinejoin="round" />
        <polygon points="398,64 416,64 412,74 394,74" fill="#38BDF8" stroke="#060A15" strokeWidth="2.2" strokeLinejoin="round" />
        <polygon points="398,82 411,82 408,91 395,91" fill="#FACC15" stroke="#060A15" strokeWidth="2.2" strokeLinejoin="round" />

        {/* 3D Extruded "STREET" wordmark centered cleanly in upper half */}
        <g transform="translate(210, 71) skewX(-4)">
          <text
            x="3.5"
            y="4.5"
            textAnchor="middle"
            fill="#7C2D12"
            stroke="#060A15"
            strokeWidth="9.5"
            strokeLinejoin="round"
            paintOrder="stroke fill"
            fontFamily="'Bungee', 'Bricolage Grotesque', sans-serif"
            fontSize="47"
            letterSpacing="3.5"
          >
            STREET
          </text>
          <text
            x="0"
            y="0"
            textAnchor="middle"
            fill="url(#sd-street-fill)"
            stroke="#060A15"
            strokeWidth="7.5"
            strokeLinejoin="round"
            paintOrder="stroke fill"
            fontFamily="'Bungee', 'Bricolage Grotesque', sans-serif"
            fontSize="47"
            letterSpacing="3.5"
          >
            STREET
          </text>
        </g>

        {/* 3D Extruded "DASH" wordmark centered cleanly in lower half */}
        <g transform="translate(210, 118) skewX(-4)">
          <text
            x="3.5"
            y="4.5"
            textAnchor="middle"
            fill="#0C4A6E"
            stroke="#060A15"
            strokeWidth="9.5"
            strokeLinejoin="round"
            paintOrder="stroke fill"
            fontFamily="'Bungee', 'Bricolage Grotesque', sans-serif"
            fontSize="47"
            letterSpacing="6.5"
          >
            DASH
          </text>
          <text
            x="0"
            y="0"
            textAnchor="middle"
            fill="url(#sd-dash-fill)"
            stroke="#060A15"
            strokeWidth="7.5"
            strokeLinejoin="round"
            paintOrder="stroke fill"
            fontFamily="'Bungee', 'Bricolage Grotesque', sans-serif"
            fontSize="47"
            letterSpacing="6.5"
          >
            DASH
          </text>
          {/* Symmetrical compact lightning bolts flanking DASH */}
          <polygon
            points="-116,-31 -101,-31 -108,-17 -98,-17 -118,2 -111,-12 -121,-12"
            fill="#FDE047"
            stroke="#060A15"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <polygon
            points="106,-31 121,-31 114,-17 124,-17 104,2 111,-12 101,-12"
            fill="#FDE047"
            stroke="#060A15"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
        </g>
      </g>
    </svg>
  );
}

