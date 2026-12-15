import type {
  MysteryBoxReward,
  RGB,
  SnowfallMode,
  ThemePalette,
  WordHuntState,
  WorldTourCityId,
} from './types';

export interface WorldTourCitySpec {
  id: Exclude<WorldTourCityId, 'auto'>;
  name: string;
  stationTitle: string;
  tagline: string;
  accentColor: string;
  hasSnow: boolean;
  palette: ThemePalette;
}

export const WORLD_TOUR_SEGMENT_METERS = 550;

export const WORLD_TOUR_CITIES: readonly WorldTourCitySpec[] = [
  {
    id: 'mumbai',
    name: 'Mumbai Express',
    stationTitle: 'MUMBAI CENTRAL',
    tagline: 'Golden Sun & Vibrant Bazaars',
    accentColor: '#F59E0B',
    hasSnow: false,
    palette: {
      name: 'Mumbai Express',
      skyTop: { r: 28, g: 126, b: 228 },
      skyMid: { r: 98, g: 186, b: 252 },
      skyHorizon: { r: 255, g: 229, b: 178 },
      sunColor: { r: 255, g: 236, b: 148 },
      skylineFar: { r: 128, g: 162, b: 204 },
      skylineNear: { r: 86, g: 118, b: 162 },
      fogColor: { r: 232, g: 224, b: 204 },
      ballast: { r: 58, g: 62, b: 76 },
      ballastEdge: { r: 92, g: 94, b: 108 },
      sleeper: { r: 112, g: 82, b: 58 },
      rail: { r: 196, g: 206, b: 220 },
      railHighlight: { r: 255, g: 248, b: 232 },
      wall: { r: 140, g: 132, b: 146 },
      buildingPalette: [
        { r: 235, g: 112, b: 84 }, // Terracotta coral
        { r: 245, g: 178, b: 64 }, // Marigold saffron
        { r: 48, g: 158, b: 184 }, // Arabian Sea teal
        { r: 208, g: 88, b: 136 }, // Bazaar magenta
        { r: 86, g: 174, b: 134 }, // Emerald arcade
      ],
      windowLit: { r: 255, g: 244, b: 206 },
      windowAlpha: 0.78,
      lampGlowAlpha: 0.14,
      starAlpha: 0.0,
    },
  },
  {
    id: 'tokyo',
    name: 'Tokyo Neon',
    stationTitle: 'SHIBUYA METRO',
    tagline: 'Sakura Twilight & Cyber Lights',
    accentColor: '#F472B6',
    hasSnow: false,
    palette: {
      name: 'Tokyo Neon',
      skyTop: { r: 44, g: 24, b: 96 },
      skyMid: { r: 168, g: 62, b: 126 },
      skyHorizon: { r: 255, g: 162, b: 132 },
      sunColor: { r: 255, g: 202, b: 134 },
      skylineFar: { r: 98, g: 52, b: 116 },
      skylineNear: { r: 62, g: 34, b: 88 },
      fogColor: { r: 214, g: 128, b: 148 },
      ballast: { r: 44, g: 38, b: 64 },
      ballastEdge: { r: 82, g: 62, b: 102 },
      sleeper: { r: 78, g: 54, b: 68 },
      rail: { r: 196, g: 182, b: 224 },
      railHighlight: { r: 255, g: 218, b: 246 },
      wall: { r: 94, g: 72, b: 118 },
      buildingPalette: [
        { r: 186, g: 68, b: 122 }, // Sakura neon
        { r: 74, g: 82, b: 168 },  // Shibuya indigo
        { r: 228, g: 114, b: 94 }, // Lantern coral
        { r: 46, g: 132, b: 164 }, // Cyber cyan
        { r: 124, g: 68, b: 158 }, // Shinjuku violet
      ],
      windowLit: { r: 255, g: 224, b: 152 },
      windowAlpha: 0.9,
      lampGlowAlpha: 0.52,
      starAlpha: 0.36,
    },
  },
  {
    id: 'new_york',
    name: 'New York Winter',
    stationTitle: 'GRAND CENTRAL',
    tagline: 'Manhattan Snowfall & Bright Lights',
    accentColor: '#38BDF8',
    hasSnow: true,
    palette: {
      name: 'New York Winter',
      skyTop: { r: 15, g: 26, b: 58 },
      skyMid: { r: 34, g: 58, b: 106 },
      skyHorizon: { r: 114, g: 154, b: 208 },
      sunColor: { r: 232, g: 244, b: 255 },
      skylineFar: { r: 48, g: 68, b: 108 },
      skylineNear: { r: 30, g: 46, b: 82 },
      fogColor: { r: 102, g: 136, b: 184 },
      ballast: { r: 36, g: 44, b: 64 },
      ballastEdge: { r: 96, g: 114, b: 146 },
      sleeper: { r: 70, g: 68, b: 82 },
      rail: { r: 174, g: 214, b: 244 },
      railHighlight: { r: 236, g: 249, b: 255 },
      wall: { r: 84, g: 102, b: 136 },
      buildingPalette: [
        { r: 132, g: 68, b: 74 },  // Brooklyn brick
        { r: 64, g: 88, b: 128 },  // Midtown steel
        { r: 78, g: 104, b: 132 }, // Glass tower
        { r: 104, g: 76, b: 96 },  // SoHo brownstone
        { r: 54, g: 96, b: 124 },  // Hudson slate
      ],
      windowLit: { r: 254, g: 240, b: 168 },
      windowAlpha: 0.94,
      lampGlowAlpha: 0.78,
      starAlpha: 0.88,
    },
  },
];

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRGB(a: RGB, b: RGB, t: number): RGB {
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
  };
}

export function getWorldTourCitySpec(id: Exclude<WorldTourCityId, 'auto'>): WorldTourCitySpec {
  return WORLD_TOUR_CITIES.find((c) => c.id === id) ?? WORLD_TOUR_CITIES[0];
}

export interface ResolvedWorldTour {
  city: WorldTourCitySpec;
  palette: ThemePalette;
  snowIntensity: number; // 0..1
}

/**
 * Resolves the active World Tour city theme (Mumbai -> Tokyo -> New York) and Snowfall intensity.
 * Supports locked city selection or continuous World Tour auto-cycling every 550 m.
 */
export function resolveWorldTour(
  distanceMeters: number,
  cityMode: WorldTourCityId = 'auto',
  snowMode: SnowfallMode = 'auto'
): ResolvedWorldTour {
  if (cityMode !== 'auto') {
    const spec = getWorldTourCitySpec(cityMode);
    const snowIntensity =
      snowMode === 'on' ? 1 : snowMode === 'off' ? 0 : spec.hasSnow ? 1 : 0;
    return {
      city: spec,
      palette: spec.palette,
      snowIntensity,
    };
  }

  const cycle = Math.max(0, distanceMeters) / WORLD_TOUR_SEGMENT_METERS;
  const idxA = Math.floor(cycle) % WORLD_TOUR_CITIES.length;
  const idxB = (idxA + 1) % WORLD_TOUR_CITIES.length;
  const frac = cycle - Math.floor(cycle);
  const t = frac < 0.72 ? 0 : (frac - 0.72) / 0.28;
  const smoothT = t * t * (3 - 2 * t);

  const cityA = WORLD_TOUR_CITIES[idxA];
  const cityB = WORLD_TOUR_CITIES[idxB];
  const activeCity = smoothT < 0.5 ? cityA : cityB;

  const autoSnow = lerpNum(cityA.hasSnow ? 1 : 0, cityB.hasSnow ? 1 : 0, smoothT);
  const snowIntensity = snowMode === 'on' ? 1 : snowMode === 'off' ? 0 : autoSnow;

  if (smoothT <= 0.001) {
    return {
      city: cityA,
      palette: cityA.palette,
      snowIntensity,
    };
  }

  const a = cityA.palette;
  const b = cityB.palette;
  return {
    city: activeCity,
    snowIntensity,
    palette: {
      name: activeCity.name,
      skyTop: lerpRGB(a.skyTop, b.skyTop, smoothT),
      skyMid: lerpRGB(a.skyMid, b.skyMid, smoothT),
      skyHorizon: lerpRGB(a.skyHorizon, b.skyHorizon, smoothT),
      sunColor: lerpRGB(a.sunColor, b.sunColor, smoothT),
      skylineFar: lerpRGB(a.skylineFar, b.skylineFar, smoothT),
      skylineNear: lerpRGB(a.skylineNear, b.skylineNear, smoothT),
      fogColor: lerpRGB(a.fogColor, b.fogColor, smoothT),
      ballast: lerpRGB(a.ballast, b.ballast, smoothT),
      ballastEdge: lerpRGB(a.ballastEdge, b.ballastEdge, smoothT),
      sleeper: lerpRGB(a.sleeper, b.sleeper, smoothT),
      rail: lerpRGB(a.rail, b.rail, smoothT),
      railHighlight: lerpRGB(a.railHighlight, b.railHighlight, smoothT),
      wall: lerpRGB(a.wall, b.wall, smoothT),
      buildingPalette: a.buildingPalette.map((col, i) =>
        lerpRGB(col, b.buildingPalette[i % b.buildingPalette.length], smoothT)
      ),
      windowLit: lerpRGB(a.windowLit, b.windowLit, smoothT),
      windowAlpha: lerpNum(a.windowAlpha, b.windowAlpha, smoothT),
      lampGlowAlpha: lerpNum(a.lampGlowAlpha, b.lampGlowAlpha, smoothT),
      starAlpha: lerpNum(a.starAlpha, b.starAlpha, smoothT),
    },
  };
}

// === Daily Word Hunt ===

const DAILY_WORDS = ['MUMBAI', 'SUBWAY', 'METRO', 'TOKYO', 'DASH', 'NEWYORK', 'WINTER'] as const;

export const WORD_HUNT_REWARD_COINS = 500;
export const WORD_HUNT_REWARD_BOARDS = 2;

export function pickDailyWord(dateKey: string): string {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }
  return DAILY_WORDS[hash % DAILY_WORDS.length];
}

export function createWordHuntState(dateKey: string): WordHuntState {
  return {
    dateKey,
    word: pickDailyWord(dateKey),
    collectedCount: 0,
    completed: false,
    rewardCoins: WORD_HUNT_REWARD_COINS,
  };
}

export function ensureWordHuntForDate(
  existing: WordHuntState | undefined,
  dateKey: string
): WordHuntState {
  if (
    !existing ||
    existing.dateKey !== dateKey ||
    typeof existing.word !== 'string' ||
    existing.word.length < 3
  ) {
    return createWordHuntState(dateKey);
  }
  const collectedCount = Math.max(
    0,
    Math.min(existing.word.length, Math.floor(existing.collectedCount || 0))
  );
  return {
    dateKey,
    word: existing.word,
    collectedCount,
    completed: collectedCount >= existing.word.length || Boolean(existing.completed),
    rewardCoins: existing.rewardCoins || WORD_HUNT_REWARD_COINS,
  };
}

export function getNextWordHuntLetter(state: WordHuntState): string | null {
  if (state.completed || state.collectedCount >= state.word.length) return null;
  return state.word[state.collectedCount] ?? null;
}

export function advanceWordHunt(state: WordHuntState): {
  next: WordHuntState;
  letter: string | null;
  justCompleted: boolean;
  rewardCoins: number;
  rewardBoards: number;
} {
  const letter = getNextWordHuntLetter(state);
  if (!letter) {
    return {
      next: state,
      letter: null,
      justCompleted: false,
      rewardCoins: 0,
      rewardBoards: 0,
    };
  }

  const nextCount = state.collectedCount + 1;
  const justCompleted = nextCount >= state.word.length;
  return {
    next: {
      ...state,
      collectedCount: nextCount,
      completed: justCompleted,
    },
    letter,
    justCompleted,
    rewardCoins: justCompleted ? state.rewardCoins : 0,
    rewardBoards: justCompleted ? WORD_HUNT_REWARD_BOARDS : 0,
  };
}

// === Mystery Box Surprise Rewards ===

export function rollMysteryBoxReward(rng: () => number = Math.random): MysteryBoxReward {
  const roll = rng();
  if (roll < 0.36) {
    return {
      kind: 'coins',
      title: 'Mystery Coins!',
      subtitle: '+250 Coins',
      coins: 250,
      hoverboards: 0,
      accentColor: '#FACC15',
    };
  }
  if (roll < 0.64) {
    return {
      kind: 'hoverboards',
      title: 'Hoverboard Pack!',
      subtitle: '+2 Hoverboards',
      coins: 50,
      hoverboards: 2,
      accentColor: '#06B6D4',
    };
  }
  if (roll < 0.8) {
    return {
      kind: 'jackpot',
      title: 'MEGA JACKPOT!',
      subtitle: '+500 Coins + 1 Board',
      coins: 500,
      hoverboards: 1,
      accentColor: '#F97316',
    };
  }
  if (roll < 0.92) {
    return {
      kind: 'score2x',
      title: 'Score x2 Surge!',
      subtitle: 'Double Score + 100 Coins',
      coins: 100,
      hoverboards: 0,
      grantPowerUp: 'score2x',
      accentColor: '#A855F7',
    };
  }
  return {
    kind: 'super_shoes',
    title: 'Super Sneakers!',
    subtitle: 'High Jump + 150 Coins',
    coins: 150,
    hoverboards: 0,
    grantPowerUp: 'super_shoes',
    accentColor: '#22C55E',
  };
}
