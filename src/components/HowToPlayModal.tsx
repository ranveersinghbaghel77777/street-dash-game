import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, X } from 'lucide-react';
import { CoinSvg, PowerUpSvg } from './GameIcons';

interface HowToPlayModalProps {
  onClose: () => void;
}

export function HowToPlayModal({ onClose }: HowToPlayModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="howto-title"
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#090D1A]/78 p-4"
    >
      <div className="animate-pop-in flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] shadow-[0_10px_0_#0B1020]">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 id="howto-title" className="font-display text-2xl font-extrabold text-white">
            How to Play
          </h2>
          <button
            type="button"
            aria-label="Close guide"
            onClick={onClose}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#263252] text-white transition-colors hover:bg-[#334470]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-5 overflow-y-auto p-5">
          {/* Controls */}
          <section>
            <h3 className="font-display text-base font-extrabold text-[#38BDF8]">
              Controls (Swipe or Keyboard)
            </h3>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              <div className="flex items-center gap-3 rounded-2xl border border-slate-700/80 bg-[#111930] p-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E293B] text-[#38BDF8]">
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="text-xs leading-snug text-slate-200">
                  <strong className="block text-white">Swipe Left / Right</strong>
                  Switch between the 3 railway lanes.
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-slate-700/80 bg-[#111930] p-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E293B] text-[#22C55E]">
                  <ArrowUp className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="text-xs leading-snug text-slate-200">
                  <strong className="block text-white">Swipe Up / Space</strong>
                  Jump over orange hurdles & grab coin arcs.
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-slate-700/80 bg-[#111930] p-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E293B] text-[#FACC15]">
                  <ArrowDown className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="text-xs leading-snug text-slate-200">
                  <strong className="block text-white">Swipe Down / S</strong>
                  Roll under overhead beams, or fast-fall mid-air.
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/40 bg-[#0D211B] p-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#064E3B] text-[#34D399]">
                  <CoinSvg className="h-6 w-6" />
                </div>
                <div className="text-xs leading-snug text-slate-200">
                  <strong className="block text-[#6EE7B7]">Ramp Trains & Rooftops</strong>
                  Run straight up half-open ramp trains to sprint & jump across train roofs!
                </div>
              </div>
            </div>
          </section>

          {/* Power-ups */}
          <section>
            <h3 className="font-display text-base font-extrabold text-[#FACC15]">Power-Ups</h3>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              <div className="flex items-center gap-3 rounded-2xl border border-rose-500/35 bg-[#111930] p-3">
                <PowerUpSvg kind="magnet" className="h-8 w-8 shrink-0" />
                <div className="text-xs leading-snug text-slate-200">
                  <strong className="block text-white">Magnet (10s)</strong>
                  Pulls coins from all 3 lanes straight to you.
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-amber-400/35 bg-[#111930] p-3">
                <PowerUpSvg kind="coin2x" className="h-8 w-8 shrink-0" />
                <div className="text-xs leading-snug text-slate-200">
                  <strong className="block text-white">2x Coins (10s)</strong>
                  Doubles every coin you collect on the track.
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-cyan-400/35 bg-[#111930] p-3">
                <PowerUpSvg kind="surfer" className="h-8 w-8 shrink-0" />
                <div className="text-xs leading-snug text-slate-200">
                  <strong className="block text-white">Surfer Board (12s)</strong>
                  Glide on a hoverboard that absorbs any train crash!
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-emerald-400/35 bg-[#111930] p-3">
                <PowerUpSvg kind="super_shoes" className="h-8 w-8 shrink-0" />
                <div className="text-xs leading-snug text-slate-200">
                  <strong className="block text-white">Jumping Shoes (10s)</strong>
                  Super spring jump — leap straight onto train roofs!
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-slate-700/80 bg-[#111930] p-3">
                <PowerUpSvg kind="shield" className="h-8 w-8 shrink-0" />
                <div className="text-xs leading-snug text-slate-200">
                  <strong className="block text-white">Shield (12s)</strong>
                  Energy barrier that blocks a hit cleanly.
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-orange-400/45 bg-[#111930] p-3">
                <PowerUpSvg kind="jetpack" className="h-8 w-8 shrink-0" />
                <div className="text-xs leading-snug text-slate-200">
                  <strong className="block text-white">Jetpack (7s)</strong>
                  Soar above all trains along a sky ribbon of coins!
                </div>
              </div>
            </div>
          </section>
        </div>

        <div className="border-t border-slate-800 p-4">
          <button
            type="button"
            onClick={onClose}
            className="font-display min-h-[48px] w-full cursor-pointer rounded-2xl border-2 border-[#0F172A] bg-[#22C55E] text-lg font-extrabold text-[#052E16] shadow-[0_4px_0_#0F172A] hover:bg-[#4ADE80] active:translate-y-0.5"
          >
            Got It!
          </button>
        </div>
      </div>
    </div>
  );
}
