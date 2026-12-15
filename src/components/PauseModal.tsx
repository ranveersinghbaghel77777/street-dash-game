import { Home, Play, RotateCcw } from 'lucide-react';

interface PauseModalProps {
  score: number;
  runCoins: number;
  onResume: () => void;
  onRestart: () => void;
  onHome: () => void;
}

export function PauseModal({
  score,
  runCoins,
  onResume,
  onRestart,
  onHome,
}: PauseModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-title"
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#090D1A]/72 p-5"
    >
      <div className="animate-pop-in w-full max-w-sm rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] p-6 shadow-[0_10px_0_#0B1020]">
        <h2
          id="pause-title"
          className="font-display text-center text-3xl font-extrabold tracking-wide text-white"
        >
          PAUSED
        </h2>

        <div className="mt-4 flex items-center justify-center gap-6 text-sm font-semibold text-slate-300">
          <span>
            Score{' '}
            <strong className="font-display text-lg text-white tabular-nums">
              {score.toLocaleString()}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-500">
            ·
          </span>
          <span>
            Coins{' '}
            <strong className="font-display text-lg text-[#FACC15] tabular-nums">
              {runCoins}
            </strong>
          </span>
        </div>

        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={onResume}
            className="font-display flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-2 border-[#0F172A] bg-[#22C55E] px-5 py-3 text-lg font-extrabold text-[#052E16] shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#4ADE80] active:translate-y-0.5 whitespace-nowrap"
          >
            <Play className="h-5 w-5 fill-current" aria-hidden="true" />
            <span>Resume</span>
          </button>

          <button
            type="button"
            onClick={onRestart}
            className="font-display flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-2 border-[#0F172A] bg-[#2563EB] px-5 py-2.5 text-base font-bold text-white shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#3B82F6] active:translate-y-0.5 whitespace-nowrap"
          >
            <RotateCcw className="h-5 w-5" aria-hidden="true" />
            <span>Restart</span>
          </button>

          <button
            type="button"
            onClick={onHome}
            className="font-display flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-2 border-[#0F172A] bg-[#263252] px-5 py-2.5 text-base font-bold text-slate-100 shadow-[0_4px_0_#0F172A] transition-transform duration-150 hover:bg-[#324169] active:translate-y-0.5 whitespace-nowrap"
          >
            <Home className="h-5 w-5" aria-hidden="true" />
            <span>Home</span>
          </button>
        </div>
      </div>
    </div>
  );
}
