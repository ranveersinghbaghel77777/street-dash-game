import { CheckCircle2, Flame, Globe, Pause, Snowflake, Sparkles } from 'lucide-react';
import type { ActivePowerUpState, DailyMissionItem, HudSnapshot, PowerUpKind } from '../game/types';
import { CoinSvg, PowerUpSvg } from './GameIcons';

interface HudOverlayProps {
  hud: HudSnapshot;
  missionToast?: DailyMissionItem | null;
  onPause: () => void;
  onActivateHoverboard?: () => void;
}

const POWERUP_META: Record<PowerUpKind, { label: string; color: string }> = {
  magnet: { label: 'Magnet', color: '#F43F5E' },
  coin2x: { label: '2x Coins', color: '#F59E0B' },
  surfer: { label: 'Hoverboard', color: '#06B6D4' },
  super_shoes: { label: 'Super Shoes', color: '#22C55E' },
  shield: { label: 'Shield', color: '#38BDF8' },
  score2x: { label: 'Score x2', color: '#FACC15' },
  jetpack: { label: 'Jetpack', color: '#FB923C' },
  pogo_stick: { label: 'Pogo Stick', color: '#84CC16' },
  mystery_box: { label: 'Mystery Box', color: '#C084FC' },
  word_letter: { label: 'Word Hunt', color: '#FACC15' },
};

function PowerUpTimerRing({ item }: { item: ActivePowerUpState }) {
  const meta = POWERUP_META[item.kind];
  const progress = Math.max(0, Math.min(1, item.remaining / item.duration));
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  return (
    <div className="flex flex-col items-center gap-0.5">
      <div
        className="relative flex h-12 w-12 items-center justify-center rounded-full bg-[#0F172A]/88 shadow-[0_3px_0_#090D1A]"
        aria-label={`${meta.label} ${item.remaining.toFixed(1)}s remaining`}
      >
        <svg className="absolute inset-0 h-12 w-12 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="4"
          />
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke={meta.color}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <PowerUpSvg kind={item.kind} className="h-6 w-6" />
      </div>
      <span
        className="font-display text-[10px] font-extrabold tracking-wide uppercase hud-text-stroke-sm"
        style={{ color: meta.color }}
      >
        {meta.label}
      </span>
    </div>
  );
}

export function HudOverlay({
  hud,
  missionToast,
  onPause,
  onActivateHoverboard,
}: HudOverlayProps) {
  const levelPct = Math.round(Math.max(0, Math.min(1, hud.levelProgress)) * 100);
  const comboActive = hud.jumpComboStreak > 0 && hud.jumpComboTimer > 0;
  const comboPct =
    hud.jumpComboDuration > 0
      ? Math.round(Math.max(0, Math.min(1, hud.jumpComboTimer / hud.jumpComboDuration)) * 100)
      : 0;
  const activeMultColor = comboActive ? hud.jumpComboColor : '#FACC15';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-6">
      {/* Top Perimeter Clusters — keeps >= 85% of playfield completely clear */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Boosted Score + Jump Streak Combo Gauge + Compact World Level Bar + Active Power-Up Rings */}
        <div className="flex flex-col items-start gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-widest text-slate-100 uppercase hud-text-stroke-sm">
              <span>Score</span>
              {hud.scoreMultiplier > 1 && (
                <span
                  key={`rate-${hud.scoreMultiplier}`}
                  style={{ color: activeMultColor }}
                  className="rounded-md border border-[#0F172A] bg-[#0F172A]/88 px-1.5 py-0.5 font-mono text-[10px] font-extrabold leading-none tracking-wider shadow-[0_2px_0_#090D1A]"
                >
                  {hud.scoreMultiplier}X RATE
                </span>
              )}
            </div>
            <div className="relative mt-0.5 flex items-center gap-2">
              <div
                key={hud.jumpComboPop ? `score-pop-${hud.jumpComboPop.id}` : 'score-steady'}
                data-testid="hud-score"
                style={comboActive ? { color: hud.jumpComboColor } : undefined}
                className={`font-display text-3xl sm:text-4xl font-extrabold leading-none tabular-nums hud-text-stroke ${
                  comboActive ? '' : 'text-white'
                } ${hud.jumpComboPop ? 'animate-score-boost' : ''}`}
              >
                {hud.score.toLocaleString()}
              </div>

              {hud.scoreMultiplier > 1 && (
                <span
                  key={`mult-${hud.jumpComboPop?.id ?? hud.scoreMultiplier}`}
                  data-testid="hud-score-multiplier"
                  style={{
                    backgroundColor: activeMultColor,
                    color: '#090D1A',
                  }}
                  className="animate-score-boost font-display inline-flex items-center rounded-lg border-2 border-[#0F172A] px-2 py-0.5 text-sm sm:text-base font-extrabold leading-none shadow-[0_3px_0_#090D1A] tabular-nums"
                >
                  x{hud.scoreMultiplier}
                </span>
              )}

              {hud.jumpComboPop && (
                <span
                  key={`float-${hud.jumpComboPop.id}`}
                  data-testid="hud-combo-bonus"
                  style={{ color: hud.jumpComboPop.color }}
                  className="animate-combo-float font-display absolute left-full top-1/2 ml-2 -translate-y-1/2 text-lg sm:text-xl font-extrabold whitespace-nowrap tabular-nums hud-text-stroke-sm"
                >
                  +{hud.jumpComboPop.bonus}
                </span>
              )}
            </div>
          </div>

          {/* Continuous Obstacle-Jump Streak Combo Meter */}
          {comboActive && (
            <div
              data-testid="hud-jump-combo"
              className="w-[172px] sm:w-[196px] rounded-xl border-2 border-[#0F172A] bg-[#0F172A]/88 px-2.5 py-1.5 shadow-[0_3px_0_#090D1A]"
            >
              <div className="flex items-center justify-between gap-1.5 text-[11px] font-extrabold leading-none">
                <span
                  className="inline-flex items-center gap-1 uppercase truncate"
                  style={{ color: hud.jumpComboColor }}
                >
                  <Flame className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
                  <span>{hud.jumpComboLabel}</span>
                </span>
                <span className="font-mono text-[11px] font-extrabold text-white tabular-nums shrink-0">
                  {hud.jumpComboStreak} {hud.jumpComboStreak === 1 ? 'Jump' : 'Jumps'}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1E293B]">
                <div
                  className="h-full rounded-full transition-[width] duration-100"
                  style={{
                    width: `${comboPct}%`,
                    backgroundColor: hud.jumpComboColor,
                  }}
                />
              </div>
            </div>
          )}

          {/* Compact 3D World Level & Progress Indicator */}
          <div data-testid="hud-level" className="w-[152px] sm:w-[176px]">
            <div className="flex items-baseline justify-between gap-1.5 text-[11px] font-extrabold hud-text-stroke-sm">
              <span className="truncate text-white">
                <span style={{ color: hud.levelAccentColor }}>LV {hud.level}</span>{' '}
                <span className="text-slate-200">· {hud.levelName}</span>
              </span>
              <span className="font-mono text-[10px] text-slate-200 tabular-nums shrink-0">
                {hud.metersToNextLevel}m
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full border border-[#0F172A] bg-[#0F172A]/85">
              <div
                className="h-full rounded-full transition-transform duration-150"
                style={{
                  width: `${levelPct}%`,
                  backgroundColor: hud.levelAccentColor,
                }}
              />
            </div>
          </div>

          {/* Compact World Tour City & Snowfall Indicator */}
          <div
            data-testid="hud-world-tour"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F172A] bg-[#0F172A]/82 px-2 py-0.5 text-[10px] font-extrabold tracking-wide text-white shadow-[0_2px_0_#090D1A]"
          >
            <Globe className="h-3 w-3 shrink-0" style={{ color: hud.worldTourAccent }} aria-hidden="true" />
            <span className="uppercase">{hud.worldTourCityName}</span>
            {hud.snowActive && (
              <Snowflake className="h-3 w-3 shrink-0 text-[#7DD3FC]" aria-label="Snowfall active" />
            )}
          </div>

          {hud.activePowerUps.length > 0 && (
            <div className="flex items-center gap-2 pt-0.5">
              {hud.activePowerUps.map((p) => (
                <PowerUpTimerRing key={p.kind} item={p} />
              ))}
            </div>
          )}
        </div>

        {/* Top-Right: Coin Counter + Pause Button + Compact Daily Word Hunt Bar */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <CoinSvg className="h-7 w-7 shrink-0" />
              <span
                data-testid="hud-coins"
                className="font-display text-2xl sm:text-3xl font-extrabold leading-none text-[#FACC15] tabular-nums hud-text-stroke"
              >
                {hud.runCoins}
              </span>
              {hud.coinMultiplier > 1 && (
                <span
                  data-testid="hud-coin-2x"
                  className="font-display text-base sm:text-lg font-extrabold text-[#FEF08A] hud-text-stroke-sm"
                >
                  2x
                </span>
              )}
            </div>

            <button
              type="button"
              tabIndex={-1}
              aria-label="Pause game"
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              className="pointer-events-auto flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#161D33]/92 text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#232F52] active:translate-y-0.5 shrink-0"
            >
              <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
            </button>
          </div>

          {/* Daily Word Hunt Compact Letter Progress */}
          <div
            data-testid="hud-word-hunt"
            aria-label={`Word Hunt ${hud.wordHunt.word}: ${hud.wordHunt.collectedCount} of ${hud.wordHunt.word.length} letters collected`}
            className="flex items-center gap-1 rounded-xl border border-[#0F172A] bg-[#0F172A]/82 px-2 py-1 shadow-[0_2px_0_#090D1A]"
          >
            {hud.wordHunt.word.split('').map((ch, idx) => {
              const collected = idx < hud.wordHunt.collectedCount;
              return (
                <span
                  key={`${hud.wordHunt.dateKey}-${idx}`}
                  className={`flex h-5 w-5 items-center justify-center rounded font-display text-[11px] font-extrabold leading-none ${
                    collected
                      ? 'bg-[#FACC15] text-[#090D1A]'
                      : 'bg-[#1E293B] text-slate-400'
                  }`}
                >
                  {ch}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* Non-blocking Level-Up Celebration Banner (sits cleanly in upper sky zone) */}
      {hud.playPhase === 'running' && hud.levelUpBanner && (
        <div
          key={hud.levelUpBanner.level}
          data-testid="level-up-banner"
          className="animate-pop-in pointer-events-none fixed left-1/2 top-20 sm:top-8 z-25 -translate-x-1/2 rounded-2xl border-2 border-[#0F172A] bg-[#131C33]/95 px-4 py-2 text-center shadow-[0_5px_0_#090D1A]"
        >
          <div className="font-display text-xs font-extrabold tracking-widest text-[#FACC15] uppercase">
            Level {hud.levelUpBanner.level} Reached
          </div>
          <div className="font-display text-lg font-extrabold leading-tight text-white whitespace-nowrap">
            {hud.levelUpBanner.name}
          </div>
          {hud.levelUpBanner.bonusCoins > 0 && (
            <div className="mt-0.5 flex items-center justify-center gap-1 font-mono text-xs font-extrabold text-[#4ADE80] tabular-nums">
              <CoinSvg className="h-3.5 w-3.5" />
              <span>+{hud.levelUpBanner.bonusCoins} Bonus Coins</span>
            </div>
          )}
        </div>
      )}

      {/* Non-blocking Mystery Box / Word Hunt Reward Toast */}
      {hud.playPhase === 'running' && hud.rewardToast && !hud.levelUpBanner && (
        <div
          key={hud.rewardToast.id}
          data-testid="reward-toast"
          style={{ borderColor: hud.rewardToast.accentColor }}
          className="animate-pop-in pointer-events-none fixed left-1/2 top-20 sm:top-8 z-25 -translate-x-1/2 rounded-2xl border-2 bg-[#131C33]/95 px-4 py-2 text-center shadow-[0_5px_0_#090D1A]"
        >
          <div
            className="flex items-center justify-center gap-1.5 font-display text-xs font-extrabold tracking-widest uppercase"
            style={{ color: hud.rewardToast.accentColor }}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{hud.rewardToast.title}</span>
          </div>
          <div className="mt-0.5 font-mono text-xs font-extrabold text-white whitespace-nowrap">
            {hud.rewardToast.subtitle}
          </div>
        </div>
      )}

      {/* Non-blocking Mid-Run Daily Mission Complete Toast */}
      {hud.playPhase === 'running' && missionToast && !hud.levelUpBanner && !hud.rewardToast && (
        <div
          key={missionToast.id}
          data-testid="mission-complete-toast"
          className="animate-pop-in pointer-events-none fixed left-1/2 top-20 sm:top-8 z-25 -translate-x-1/2 rounded-2xl border-2 border-[#22C55E] bg-[#10242B]/95 px-4 py-2 text-center shadow-[0_5px_0_#090D1A]"
        >
          <div className="flex items-center justify-center gap-1.5 font-display text-xs font-extrabold tracking-widest text-[#4ADE80] uppercase">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Daily Mission Done</span>
          </div>
          <div className="font-display text-base font-extrabold leading-tight text-white whitespace-nowrap">
            {missionToast.title}
          </div>
          <div className="mt-0.5 flex items-center justify-center gap-1 font-mono text-xs font-extrabold text-[#FACC15] tabular-nums">
            <CoinSvg className="h-3.5 w-3.5" />
            <span>+{missionToast.rewardCoins} Ready to Claim</span>
          </div>
        </div>
      )}

      {/* Center Countdown (3 - 2 - 1 - GO!) */}
      {hud.playPhase === 'countdown' && hud.countdownLabel && (
        <div className="flex flex-1 items-center justify-center">
          <div
            key={hud.countdownLabel}
            data-testid="countdown-label"
            className="font-display animate-countdown-pop text-7xl sm:text-8xl font-extrabold tracking-tight text-[#FACC15] hud-text-stroke"
          >
            {hud.countdownLabel}
          </div>
        </div>
      )}

      {/* Bottom-Left Compact Double-Tap Hoverboard Quick Trigger */}
      {hud.playPhase === 'running' && (
        <div className="flex items-end justify-between">
          <button
            type="button"
            tabIndex={-1}
            data-testid="hud-hoverboard-btn"
            aria-label={`Activate Hoverboard (${hud.hoverboardCount} available)`}
            disabled={hud.surferActive || hud.hoverboardCount <= 0}
            onClick={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              onActivateHoverboard?.();
            }}
            className={`pointer-events-auto flex items-center gap-2 rounded-2xl border-2 border-[#0F172A] px-3 py-2 text-left shadow-[0_4px_0_#090D1A] transition-transform duration-150 ${
              hud.surferActive
                ? 'bg-[#0891B2]/95 text-white'
                : hud.hoverboardCount > 0
                  ? 'cursor-pointer bg-[#161D33]/92 text-white hover:bg-[#1E2B4D] active:translate-y-0.5'
                  : 'bg-[#161D33]/65 text-slate-400 opacity-75'
            }`}
          >
            <PowerUpSvg kind="surfer" className="h-6 w-6 shrink-0" />
            <div className="leading-tight">
              <div className="flex items-center gap-1.5 font-display text-xs font-extrabold">
                <span>{hud.surferActive ? 'ACTIVE' : 'BOARD'}</span>
                <span
                  data-testid="hud-hoverboard-count"
                  className="rounded bg-[#0F172A] px-1.5 py-0.5 font-mono text-[11px] text-[#67E8F9] tabular-nums"
                >
                  x{hud.hoverboardCount}
                </span>
              </div>
              <div className="text-[10px] font-bold text-slate-300">
                {hud.surferActive ? 'Crash Shield On' : '2x Tap / H'}
              </div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
