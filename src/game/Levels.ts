export interface LevelDefinition {
  level: number;
  name: string;
  zone: string;
  startDistance: number;
  endDistance: number;
  bonusCoins: number;
  accentColor: string;
}

export interface LevelProgressState {
  level: number;
  name: string;
  zone: string;
  startDistance: number;
  nextDistance: number;
  progress01: number;
  metersToNext: number;
  bonusCoins: number;
  accentColor: string;
}

export const WORLD_LEVELS: readonly LevelDefinition[] = [
  {
    level: 1,
    name: 'Metro Outskirts',
    zone: 'Day City',
    startDistance: 0,
    endDistance: 350,
    bonusCoins: 0,
    accentColor: '#38BDF8',
  },
  {
    level: 2,
    name: 'Midtown Rush',
    zone: 'Day City',
    startDistance: 350,
    endDistance: 750,
    bonusCoins: 25,
    accentColor: '#4ADE80',
  },
  {
    level: 3,
    name: 'Sunset Viaduct',
    zone: 'Sunset Blvd',
    startDistance: 750,
    endDistance: 1250,
    bonusCoins: 40,
    accentColor: '#FB923C',
  },
  {
    level: 4,
    name: 'Golden Express',
    zone: 'Sunset Blvd',
    startDistance: 1250,
    endDistance: 1800,
    bonusCoins: 60,
    accentColor: '#FACC15',
  },
  {
    level: 5,
    name: 'Neon District',
    zone: 'Night Neon',
    startDistance: 1800,
    endDistance: 2400,
    bonusCoins: 80,
    accentColor: '#A78BFA',
  },
  {
    level: 6,
    name: 'Stark Skyline',
    zone: 'Night Neon',
    startDistance: 2400,
    endDistance: 3100,
    bonusCoins: 100,
    accentColor: '#38BDF8',
  },
  {
    level: 7,
    name: 'Quantum Overdrive',
    zone: 'Hyper Cycle',
    startDistance: 3100,
    endDistance: 3900,
    bonusCoins: 125,
    accentColor: '#F43F5E',
  },
] as const;

const ENDLESS_LEVEL_SPAN = 850;
const LAST_NAMED = WORLD_LEVELS[WORLD_LEVELS.length - 1];

export function getLevelByNumber(levelNum: number): LevelDefinition {
  const safeLv = Math.max(1, Math.floor(levelNum));
  if (safeLv <= WORLD_LEVELS.length) {
    return WORLD_LEVELS[safeLv - 1];
  }
  const extraIndex = safeLv - WORLD_LEVELS.length - 1;
  const startDistance = LAST_NAMED.endDistance + extraIndex * ENDLESS_LEVEL_SPAN;
  return {
    level: safeLv,
    name: `Avengers Legend ${extraIndex + 1}`,
    zone: 'Endless Elite',
    startDistance,
    endDistance: startDistance + ENDLESS_LEVEL_SPAN,
    bonusCoins: 150,
    accentColor: '#FACC15',
  };
}

export function getLevelProgress(distance: number): LevelProgressState {
  const d = Math.max(0, Number.isFinite(distance) ? distance : 0);

  for (let i = 0; i < WORLD_LEVELS.length; i++) {
    const def = WORLD_LEVELS[i];
    if (d < def.endDistance) {
      const span = Math.max(1, def.endDistance - def.startDistance);
      const progress01 = Math.max(0, Math.min(1, (d - def.startDistance) / span));
      return {
        level: def.level,
        name: def.name,
        zone: def.zone,
        startDistance: def.startDistance,
        nextDistance: def.endDistance,
        progress01,
        metersToNext: Math.max(1, Math.ceil(def.endDistance - d)),
        bonusCoins: def.bonusCoins,
        accentColor: def.accentColor,
      };
    }
  }

  const beyond = d - LAST_NAMED.endDistance;
  const extraIdx = Math.floor(beyond / ENDLESS_LEVEL_SPAN);
  const def = getLevelByNumber(WORLD_LEVELS.length + 1 + extraIdx);
  const span = Math.max(1, def.endDistance - def.startDistance);
  const progress01 = Math.max(0, Math.min(1, (d - def.startDistance) / span));

  return {
    level: def.level,
    name: def.name,
    zone: def.zone,
    startDistance: def.startDistance,
    nextDistance: def.endDistance,
    progress01,
    metersToNext: Math.max(1, Math.ceil(def.endDistance - d)),
    bonusCoins: def.bonusCoins,
    accentColor: def.accentColor,
  };
}
