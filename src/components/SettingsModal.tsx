import { Globe, Music, Smartphone, Snowflake, Trash2, Volume2, X } from 'lucide-react';
import { useState } from 'react';
import type { GameSettings, SnowfallMode, WorldTourCityId } from '../game/types';

interface SettingsModalProps {
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onResetProgress: () => void;
  onClose: () => void;
}

const CITY_OPTIONS: readonly { id: WorldTourCityId; label: string }[] = [
  { id: 'auto', label: 'Tour' },
  { id: 'mumbai', label: 'Mumbai' },
  { id: 'tokyo', label: 'Tokyo' },
  { id: 'new_york', label: 'NY' },
];

const SNOW_OPTIONS: readonly { id: SnowfallMode; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'on', label: 'On' },
  { id: 'off', label: 'Off' },
];

export function SettingsModal({
  settings,
  onUpdateSettings,
  onResetProgress,
  onClose,
}: SettingsModalProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);

  const activeCity: WorldTourCityId = settings.worldTourCity ?? 'auto';
  const activeSnow: SnowfallMode = settings.snowfallMode ?? 'auto';

  const toggle = (key: 'sfxEnabled' | 'musicEnabled' | 'vibrationEnabled') => {
    onUpdateSettings({
      ...settings,
      [key]: !settings[key],
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#090D1A]/78 p-4"
    >
      <div className="animate-pop-in max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] p-6 shadow-[0_10px_0_#0B1020]">
        <div className="flex items-center justify-between">
          <h2 id="settings-title" className="font-display text-2xl font-extrabold text-white">
            Settings
          </h2>
          <button
            type="button"
            aria-label="Close settings"
            onClick={onClose}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#263252] text-white transition-colors hover:bg-[#334470]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-3">
          {/* World Tour City Selector */}
          <div className="rounded-2xl border-2 border-[#29375C] bg-[#111930] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Globe className="h-4.5 w-4.5 text-[#F59E0B]" aria-hidden="true" />
              <span className="text-sm font-bold text-white">World Tour Theme</span>
            </div>
            <div className="mt-2.5 grid grid-cols-4 gap-1.5">
              {CITY_OPTIONS.map((opt) => {
                const selected = activeCity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`World Tour ${opt.label}`}
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        worldTourCity: opt.id,
                      })
                    }
                    className={`min-h-[36px] cursor-pointer rounded-xl border-2 border-[#0F172A] px-2 text-xs font-extrabold transition-colors ${
                      selected
                        ? 'bg-[#F59E0B] text-[#090D1A]'
                        : 'bg-[#263252] text-slate-200 hover:bg-[#334470]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Snowfall Weather Control */}
          <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-[#29375C] bg-[#111930] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Snowflake className="h-4.5 w-4.5 text-[#38BDF8]" aria-hidden="true" />
              <span className="text-sm font-bold text-white">Snowfall</span>
            </div>
            <div className="flex items-center gap-1.5">
              {SNOW_OPTIONS.map((opt) => {
                const selected = activeSnow === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`Snowfall ${opt.label}`}
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        snowfallMode: opt.id,
                      })
                    }
                    className={`min-h-[34px] min-w-[48px] cursor-pointer rounded-xl border-2 border-[#0F172A] px-2 text-xs font-extrabold transition-colors ${
                      selected
                        ? 'bg-[#38BDF8] text-[#090D1A]'
                        : 'bg-[#263252] text-slate-200 hover:bg-[#334470]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sound Effects */}
          <div className="flex items-center justify-between rounded-2xl border-2 border-[#29375C] bg-[#111930] px-4 py-3">
            <div className="flex items-center gap-3">
              <Volume2 className="h-5 w-5 text-[#38BDF8]" aria-hidden="true" />
              <span className="text-sm font-bold text-white">Sound Effects</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.sfxEnabled}
              aria-label="Toggle Sound Effects"
              onClick={() => toggle('sfxEnabled')}
              className={`min-h-[38px] min-w-[68px] cursor-pointer rounded-xl border-2 border-[#0F172A] px-3 text-xs font-extrabold tracking-wide transition-colors ${
                settings.sfxEnabled
                  ? 'bg-[#22C55E] text-[#052E16]'
                  : 'bg-[#334155] text-slate-300'
              }`}
            >
              {settings.sfxEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Music */}
          <div className="flex items-center justify-between rounded-2xl border-2 border-[#29375C] bg-[#111930] px-4 py-3">
            <div className="flex items-center gap-3">
              <Music className="h-5 w-5 text-[#FACC15]" aria-hidden="true" />
              <span className="text-sm font-bold text-white">Music</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.musicEnabled}
              aria-label="Toggle Music"
              onClick={() => toggle('musicEnabled')}
              className={`min-h-[38px] min-w-[68px] cursor-pointer rounded-xl border-2 border-[#0F172A] px-3 text-xs font-extrabold tracking-wide transition-colors ${
                settings.musicEnabled
                  ? 'bg-[#22C55E] text-[#052E16]'
                  : 'bg-[#334155] text-slate-300'
              }`}
            >
              {settings.musicEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Vibration */}
          <div className="flex items-center justify-between rounded-2xl border-2 border-[#29375C] bg-[#111930] px-4 py-3">
            <div className="flex items-center gap-3">
              <Smartphone className="h-5 w-5 text-[#FB923C]" aria-hidden="true" />
              <span className="text-sm font-bold text-white">Vibration</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.vibrationEnabled}
              aria-label="Toggle Vibration"
              onClick={() => toggle('vibrationEnabled')}
              className={`min-h-[38px] min-w-[68px] cursor-pointer rounded-xl border-2 border-[#0F172A] px-3 text-xs font-extrabold tracking-wide transition-colors ${
                settings.vibrationEnabled
                  ? 'bg-[#22C55E] text-[#052E16]'
                  : 'bg-[#334155] text-slate-300'
              }`}
            >
              {settings.vibrationEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {/* Reset Progress with Confirmation */}
        <div className="mt-6 border-t border-slate-800 pt-5">
          {!confirmingReset ? (
            <button
              type="button"
              onClick={() => setConfirmingReset(true)}
              className="flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#7F1D1D] bg-[#450A0A] px-4 py-2.5 text-sm font-bold text-[#FCA5A5] transition-colors hover:bg-[#7F1D1D]/70"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Reset Progress</span>
            </button>
          ) : (
            <div className="rounded-2xl border-2 border-[#EF4444] bg-[#2A1018] p-4">
              <p className="text-center text-sm font-semibold text-white">
                Reset best score, coins, and unlocked skins?
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="min-h-[42px] cursor-pointer rounded-xl border-2 border-[#0F172A] bg-[#263252] text-sm font-bold text-white hover:bg-[#334470]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetProgress();
                    setConfirmingReset(false);
                  }}
                  className="min-h-[42px] cursor-pointer rounded-xl border-2 border-[#0F172A] bg-[#EF4444] text-sm font-extrabold text-white hover:bg-[#F87171]"
                >
                  Confirm Reset
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
