import { Check, Lock, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { drawRunnerCharacter } from '../game/CharacterRenderer';
import { GameConfig, getSkinById } from '../game/GameConfig';
import { LOGIN_STREAK_REWARDS } from '../game/LoginStreak';
import { RunnerAnimator, type RunnerMotionInput } from '../game/RunnerRig';
import type { RunnerSkin, SkinRarity } from '../game/types';
import { CoinSvg } from './GameIcons';

const STREAK_DAY_BY_SKIN_ID = new Map<string, number>(
  LOGIN_STREAK_REWARDS.filter((r) => r.skinId).map((r) => [r.skinId!, r.day])
);

function getShopRarityClass(rarity?: SkinRarity): string {
  switch (rarity) {
    case 'mythic':
      return 'text-[#34D399]';
    case 'epic':
      return 'text-[#C084FC]';
    case 'rare':
      return 'text-[#FB7185]';
    default:
      return 'text-[#38BDF8]';
  }
}

interface ShopModalProps {
  totalCoins: number;
  ownedSkins: string[];
  selectedSkinId: string;
  recentBonusNote?: string | null;
  onSelectOrBuy: (skinId: string) => void;
  onClose: () => void;
}

function SkinPreviewCanvas({ skin }: { skin: RunnerSkin }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const skinRef = useRef(skin);
  skinRef.current = skin;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const animator = new RunnerAnimator();
    const motionInput: RunnerMotionInput = {
      dt: 0.016,
      speed: 18,
      playerX: 0,
      playerY: 0,
      playerVy: 0,
      supportY: 0,
      isJumping: false,
      isSliding: false,
      slideTimer: 0,
      isSwitchingLanes: false,
      laneStartX: 0,
      laneTargetX: 0,
      laneSwitchElapsed: GameConfig.LANE_SWITCH_DURATION,
      stumbleWobbleTimer: 0,
      isJetpackFlying: false,
      isIdle: true,
      isDying: false,
      isPaused: false,
    };

    let rafId = 0;
    let disposed = false;
    let lastNow = performance.now();

    const drawPreview = (now: number) => {
      if (disposed) return;
      const dt = Math.max(0, Math.min(GameConfig.MAX_DT, (now - lastNow) / 1000));
      lastNow = now;

      motionInput.dt = dt;
      const rig = animator.update(motionInput);

      const dpr = Math.max(2, Math.min(window.devicePixelRatio || 1, 3));
      const cssW = 148;
      const cssH = 148;
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      // Stylized spotlight pedestal
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.ellipse(cssW * 0.5, cssH * 0.86, 48, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = skinRef.current.hoodieAccent;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Reuses the EXACT same articulated drawRunnerCharacter + RunnerAnimator from gameplay!
      drawRunnerCharacter(ctx, {
        x: cssW * 0.5,
        y: cssH * 0.84,
        groundY: cssH * 0.85,
        scale: 52,
        skin: skinRef.current,
        pose: 'idle',
        animTime: rig.clockSec,
        rig,
        facingFront: true,
      });

      ctx.restore();
      rafId = requestAnimationFrame(drawPreview);
    };

    rafId = requestAnimationFrame(drawPreview);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={148}
      height={148}
      className="h-[136px] w-[136px] sm:h-[148px] sm:w-[148px] shrink-0"
      aria-label={`Animated preview of ${skin.name}`}
    />
  );
}

export function ShopModal({
  totalCoins,
  ownedSkins,
  selectedSkinId,
  recentBonusNote = null,
  onSelectOrBuy,
  onClose,
}: ShopModalProps) {
  const [previewId, setPreviewId] = useState(selectedSkinId);
  const previewSkin = getSkinById(previewId);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shop-title"
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#090D1A]/82 p-3 sm:p-5"
    >
      <div className="animate-pop-in flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] shadow-[0_10px_0_#0B1020]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 bg-[#10172B] px-5 py-3.5">
          <div className="min-w-0">
            <h2 id="shop-title" className="font-display text-xl sm:text-2xl font-extrabold text-white truncate">
              Avengers Roster
            </h2>
            <div className="text-xs font-semibold text-slate-300 tabular-nums">
              {ownedSkins.length} / {GameConfig.SKINS.length} Unlocked
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0F172A] px-3 py-1.5">
              <CoinSvg className="h-5 w-5" />
              <span
                data-testid="shop-coins"
                className="font-display text-base font-extrabold text-[#FACC15] tabular-nums"
              >
                {totalCoins.toLocaleString()}
              </span>
            </div>

            <button
              type="button"
              aria-label="Close shop"
              onClick={onClose}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#263252] text-white transition-colors hover:bg-[#334470]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Animated Preview Stage */}
        <div className="flex items-center gap-4 border-b border-slate-800 bg-[#111930] px-5 py-2.5">
          <SkinPreviewCanvas skin={previewSkin} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-bold tracking-wider uppercase">
              <span className={getShopRarityClass(previewSkin.rarity)}>
                {previewSkin.rarity && previewSkin.rarity !== 'standard'
                  ? `${previewSkin.rarity} · `
                  : ''}
                {previewSkin.subtitle ?? 'Playable Avenger'}
              </span>
              {STREAK_DAY_BY_SKIN_ID.has(previewSkin.id) &&
                !ownedSkins.includes(previewSkin.id) && (
                  <span className="text-[#FB923C]">
                    · Free on Day {STREAK_DAY_BY_SKIN_ID.get(previewSkin.id)} Streak
                  </span>
                )}
            </div>
            <div
              data-testid="shop-preview-name"
              className="font-display mt-0.5 text-xl sm:text-2xl font-extrabold text-white truncate"
            >
              {previewSkin.name}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span
                className="h-4 w-4 rounded-full border border-white/40"
                style={{ backgroundColor: previewSkin.hoodieColor }}
                title="Suit color"
              />
              <span
                className="h-4 w-4 rounded-full border border-white/40"
                style={{ backgroundColor: previewSkin.capColor }}
                title="Headgear color"
              />
              <span
                className="h-4 w-4 rounded-full border border-white/40"
                style={{ backgroundColor: previewSkin.hoodieAccent }}
                title="Accent color"
              />
            </div>

            {recentBonusNote && (
              <div className="mt-2 flex items-center gap-1.5 text-xs font-extrabold text-[#4ADE80]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{recentBonusNote}</span>
              </div>
            )}
          </div>
        </div>

        {/* Full 11-Avenger Responsive Grid */}
        <div
          data-testid="shop-hero-grid"
          className="grid grid-cols-2 gap-3 overflow-y-auto p-4 sm:grid-cols-3 sm:p-5"
        >
          {GameConfig.SKINS.map((skin) => {
            const isOwned = ownedSkins.includes(skin.id);
            const isSelected = selectedSkinId === skin.id;
            const canAfford = totalCoins >= skin.price;
            const isPreviewed = previewId === skin.id;

            return (
              <div
                key={skin.id}
                data-hero-id={skin.id}
                onMouseEnter={() => setPreviewId(skin.id)}
                onClick={() => setPreviewId(skin.id)}
                className={`flex cursor-pointer flex-col justify-between rounded-2xl border-2 p-3 transition-colors ${
                  isSelected
                    ? 'border-[#22C55E] bg-[#162B36]'
                    : isPreviewed
                      ? 'border-[#38BDF8] bg-[#1D2847]'
                      : 'border-[#29375C] bg-[#121A30]'
                }`}
              >
                <div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreviewId(skin.id);
                    }}
                    className="font-display w-full cursor-pointer text-left text-sm sm:text-base font-extrabold text-white truncate hover:text-[#38BDF8]"
                  >
                    {skin.name}
                  </button>
                  {skin.subtitle && (
                    <div className="mt-0.5 text-[11px] font-semibold text-slate-300 truncate">
                      {skin.rarity && skin.rarity !== 'standard' && (
                        <span className={`font-extrabold uppercase ${getShopRarityClass(skin.rarity)}`}>
                          {skin.rarity} ·{' '}
                        </span>
                      )}
                      {skin.subtitle}
                    </div>
                  )}
                  {!isOwned && STREAK_DAY_BY_SKIN_ID.has(skin.id) && (
                    <div className="mt-0.5 text-[10px] font-bold text-[#FB923C] truncate">
                      Day {STREAK_DAY_BY_SKIN_ID.get(skin.id)} Login Streak reward
                    </div>
                  )}
                </div>

                {/* Color swatches */}
                <div className="my-2 flex items-center gap-1.5">
                  <span
                    className="h-3.5 flex-1 rounded-md border border-black/40"
                    style={{ backgroundColor: skin.hoodieColor }}
                  />
                  <span
                    className="h-3.5 w-4 rounded-md border border-black/40"
                    style={{ backgroundColor: skin.capColor }}
                  />
                  <span
                    className="h-3.5 w-4 rounded-md border border-black/40"
                    style={{ backgroundColor: skin.hoodieAccent }}
                  />
                </div>

                {isSelected ? (
                  <button
                    type="button"
                    disabled
                    aria-label={`${skin.name} selected`}
                    className="flex min-h-[38px] w-full items-center justify-center gap-1 rounded-xl border border-[#22C55E]/50 bg-[#15803D]/30 px-2 py-1.5 text-xs font-extrabold text-[#86EFAC] whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Selected</span>
                  </button>
                ) : isOwned ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreviewId(skin.id);
                      onSelectOrBuy(skin.id);
                    }}
                    className="flex min-h-[38px] w-full cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#2563EB] px-2 py-1.5 text-xs font-extrabold text-white shadow-[0_3px_0_#0F172A] hover:bg-[#3B82F6] active:translate-y-0.5 whitespace-nowrap"
                  >
                    Select
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreviewId(skin.id);
                      onSelectOrBuy(skin.id);
                    }}
                    aria-label={`Buy ${skin.name} for ${skin.price} coins`}
                    className={`flex min-h-[38px] w-full items-center justify-center gap-1 rounded-xl border-2 border-[#0F172A] px-2 py-1.5 text-xs font-extrabold tabular-nums whitespace-nowrap ${
                      canAfford
                        ? 'cursor-pointer bg-[#FACC15] text-[#0F172A] shadow-[0_3px_0_#0F172A] hover:bg-[#FDE047] active:translate-y-0.5'
                        : 'cursor-not-allowed bg-[#1E293B] text-slate-400'
                    }`}
                  >
                    {!canAfford && <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />}
                    <CoinSvg className="h-3.5 w-3.5 shrink-0" />
                    <span>{skin.price}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
