import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type FieldValue,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { getLocalDateKey } from './DailyMissions';
import { GameConfig } from './GameConfig';
import { createDefaultLoginStreakState, sanitizeLoginStreakState } from './LoginStreak';
import type { CareerStats, LoginStreakState, SaveData } from './types';

export const VALID_SKIN_IDS: readonly string[] = GameConfig.SKINS.map((s) => s.id);
export const VALID_FEEDBACK_CATEGORIES = [
  'Controls',
  'Camera',
  'Visuals',
  'Gameplay',
  'Feature',
  'Other',
] as const;
export const VALID_FEEDBACK_SEVERITIES = ['low', 'medium', 'high'] as const;
export const VALID_FEEDBACK_STATUSES = ['new', 'reviewed', 'resolved'] as const;

export type CloudFeedbackCategory = (typeof VALID_FEEDBACK_CATEGORIES)[number];
export type CloudFeedbackSeverity = (typeof VALID_FEEDBACK_SEVERITIES)[number];
export type CloudFeedbackStatus = (typeof VALID_FEEDBACK_STATUSES)[number];

export const MAX_REWARD_ADS_PER_DAY = 5;
export const REWARD_AD_COINS = 100;

export interface RewardAdState {
  dateKey: string;
  claimsToday: number;
}

export interface GlobalLeaderboardRecord {
  uid: string;
  displayName: string;
  bestScore: number;
  bestDistance: number;
  highestLevel: number;
  selectedSkinId: string;
  updatedAtMs: number;
}

export interface CloudFeedbackRecord {
  id: string;
  authorUid: string;
  authorEmail: string;
  authorName: string;
  category: CloudFeedbackCategory;
  severity: CloudFeedbackSeverity;
  summary: string;
  requestedChange: string;
  rawMessage: string;
  contextLabel: string;
  status: CloudFeedbackStatus;
  ownerNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface OwnerDashboardStats {
  totalPlayers: number;
  totalFeedback: number;
  leaderboardCount: number;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isSafeDocumentId(id: string): boolean {
  return typeof id === 'string' && VALID_ID_REGEX.test(id);
}

function clampInt(val: unknown, min: number, max: number, fallback = min): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(val)));
}

function sanitizeSafeUrl(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, maxLen);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    return '';
  }
  return '';
}

function sanitizeSkinList(raw: unknown, minOne: boolean): string[] {
  const validSet = new Set(VALID_SKIN_IDS);
  const filtered = Array.isArray(raw)
    ? Array.from(
        new Set(raw.filter((s): s is string => typeof s === 'string' && validSet.has(s)))
      ).slice(0, 11)
    : [];
  if (minOne && filtered.length === 0) {
    return [VALID_SKIN_IDS[0]];
  }
  return filtered;
}

export function sanitizeCareerStatsForCloud(stats: CareerStats): CareerStats {
  return {
    totalRuns: clampInt(stats.totalRuns, 0, 1_000_000, 0),
    totalDistance: clampInt(stats.totalDistance, 0, 500_000_000, 0),
    lifetimeCoins: clampInt(stats.lifetimeCoins, 0, 50_000_000, 0),
    bestRunCoins: clampInt(stats.bestRunCoins, 0, 500_000, 0),
    bestRunDistance: clampInt(stats.bestRunDistance, 0, 500_000, 0),
    highestLevel: clampInt(stats.highestLevel, 1, 50, 1),
  };
}

export function sanitizeLoginStreakForCloud(streak?: LoginStreakState): LoginStreakState {
  const s = sanitizeLoginStreakState(streak ?? createDefaultLoginStreakState());
  return {
    currentStreak: clampInt(s.currentStreak, 0, 5000, 0),
    longestStreak: clampInt(s.longestStreak, 0, 5000, 0),
    totalDaysClaimed: clampInt(s.totalDaysClaimed, 0, 5000, 0),
    cyclesCompleted: clampInt(s.cyclesCompleted, 0, 1000, 0),
    lastClaimDateKey: s.lastClaimDateKey ? s.lastClaimDateKey.slice(0, 16) : null,
    claimedSkinIds: sanitizeSkinList(s.claimedSkinIds, false),
  };
}

export function normalizeRewardAdState(
  rawDateKey: unknown,
  rawClaims: unknown,
  todayKey: string = getLocalDateKey()
): RewardAdState {
  const storedDate = typeof rawDateKey === 'string' ? rawDateKey.slice(0, 16) : '';
  if (storedDate !== todayKey) {
    return { dateKey: todayKey, claimsToday: 0 };
  }
  return {
    dateKey: todayKey,
    claimsToday: clampInt(rawClaims, 0, MAX_REWARD_ADS_PER_DAY, 0),
  };
}

export interface PlayerProfileWritePayload {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  bestScore: number;
  totalCoins: number;
  hoverboardCount: number;
  ownedSkins: string[];
  selectedSkinId: string;
  careerStats: CareerStats;
  claimedAchievements: string[];
  loginStreak: LoginStreakState;
  rewardAdDateKey: string;
  rewardAdClaimsToday: number;
  createdAt?: FieldValue | Timestamp;
  updatedAt: FieldValue;
}

export function buildPlayerProfilePayload(
  identity: { uid: string; email: string; displayName: string; photoURL: string },
  save: SaveData,
  rewardAdState: RewardAdState,
  includeCreatedAt: boolean
): PlayerProfileWritePayload {
  const ownedSkins = sanitizeSkinList(save.ownedSkins, true);
  const selectedSkinId = ownedSkins.includes(save.selectedSkinId)
    ? save.selectedSkinId
    : ownedSkins[0];
  const normalizedAd = normalizeRewardAdState(
    rewardAdState.dateKey,
    rewardAdState.claimsToday
  );

  const payload: PlayerProfileWritePayload = {
    uid: identity.uid.slice(0, 128),
    email: identity.email.trim().slice(0, 160),
    displayName: (identity.displayName.trim() || 'Runner').slice(0, 80),
    photoURL: sanitizeSafeUrl(identity.photoURL, 512),
    bestScore: clampInt(save.bestScore, 0, 50_000_000, 0),
    totalCoins: clampInt(save.totalCoins, 0, 5_000_000, 0),
    hoverboardCount: clampInt(save.hoverboardCount ?? 3, 0, 999, 3),
    ownedSkins,
    selectedSkinId,
    careerStats: sanitizeCareerStatsForCloud(save.careerStats),
    claimedAchievements: Array.isArray(save.claimedAchievements)
      ? Array.from(
          new Set(
            save.claimedAchievements
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim().slice(0, 64))
          )
        ).slice(0, 25)
      : [],
    loginStreak: sanitizeLoginStreakForCloud(save.loginStreak),
    rewardAdDateKey: normalizedAd.dateKey,
    rewardAdClaimsToday: normalizedAd.claimsToday,
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) {
    payload.createdAt = serverTimestamp();
  }
  return payload;
}

export function buildLeaderboardPayload(
  identity: { uid: string; displayName: string },
  save: SaveData,
  includeCreatedAt: boolean
) {
  const ownedSkins = sanitizeSkinList(save.ownedSkins, true);
  const selectedSkinId = ownedSkins.includes(save.selectedSkinId)
    ? save.selectedSkinId
    : ownedSkins[0];

  const payload: Record<string, unknown> = {
    uid: identity.uid.slice(0, 128),
    displayName: (identity.displayName.trim() || 'Runner').slice(0, 60),
    bestScore: clampInt(save.bestScore, 0, 50_000_000, 0),
    bestDistance: clampInt(save.careerStats.bestRunDistance, 0, 500_000, 0),
    highestLevel: clampInt(save.careerStats.highestLevel, 1, 50, 1),
    selectedSkinId,
    updatedAt: serverTimestamp(),
  };
  if (includeCreatedAt) {
    payload.createdAt = serverTimestamp();
  }
  return payload;
}

export function buildFeedbackPayload(
  identity: { uid: string; email: string; displayName: string },
  input: {
    category: string;
    severity: string;
    summary: string;
    requestedChange: string;
    rawMessage: string;
    contextLabel: string;
  }
) {
  const category: CloudFeedbackCategory = VALID_FEEDBACK_CATEGORIES.includes(
    input.category as CloudFeedbackCategory
  )
    ? (input.category as CloudFeedbackCategory)
    : 'Other';
  const severity: CloudFeedbackSeverity = VALID_FEEDBACK_SEVERITIES.includes(
    input.severity as CloudFeedbackSeverity
  )
    ? (input.severity as CloudFeedbackSeverity)
    : 'medium';

  const safeRaw = (input.rawMessage.trim() || 'Player feedback').slice(0, 1000);
  const safeSummary = (input.summary.trim() || safeRaw).slice(0, 200);
  const safeChange = (input.requestedChange.trim() || safeSummary).slice(0, 400);

  return {
    authorUid: identity.uid.slice(0, 128),
    authorEmail: identity.email.trim().slice(0, 160),
    authorName: (identity.displayName.trim() || 'Runner').slice(0, 80),
    category,
    severity,
    summary: safeSummary,
    requestedChange: safeChange,
    rawMessage: safeRaw,
    contextLabel: input.contextLabel.trim().slice(0, 120),
    status: 'new' as CloudFeedbackStatus,
    ownerNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function mergeCloudProfileIntoSave(
  localSave: SaveData,
  cloudData: Record<string, unknown>
): { merged: SaveData; rewardAdState: RewardAdState } {
  const cloudSkins = sanitizeSkinList(cloudData.ownedSkins, true);
  const ownedSkins = Array.from(new Set([...localSave.ownedSkins, ...cloudSkins])).slice(0, 11);
  const cloudSelected =
    typeof cloudData.selectedSkinId === 'string' && ownedSkins.includes(cloudData.selectedSkinId)
      ? cloudData.selectedSkinId
      : localSave.selectedSkinId;

  const cloudCareer = (cloudData.careerStats ?? {}) as Partial<CareerStats>;
  const mergedCareer: CareerStats = {
    totalRuns: Math.max(localSave.careerStats.totalRuns, clampInt(cloudCareer.totalRuns, 0, 1_000_000, 0)),
    totalDistance: Math.max(
      localSave.careerStats.totalDistance,
      clampInt(cloudCareer.totalDistance, 0, 500_000_000, 0)
    ),
    lifetimeCoins: Math.max(
      localSave.careerStats.lifetimeCoins,
      clampInt(cloudCareer.lifetimeCoins, 0, 50_000_000, 0)
    ),
    bestRunCoins: Math.max(
      localSave.careerStats.bestRunCoins,
      clampInt(cloudCareer.bestRunCoins, 0, 500_000, 0)
    ),
    bestRunDistance: Math.max(
      localSave.careerStats.bestRunDistance,
      clampInt(cloudCareer.bestRunDistance, 0, 500_000, 0)
    ),
    highestLevel: Math.max(
      localSave.careerStats.highestLevel,
      clampInt(cloudCareer.highestLevel, 1, 50, 1)
    ),
  };

  const cloudAchievements = Array.isArray(cloudData.claimedAchievements)
    ? cloudData.claimedAchievements.filter((id): id is string => typeof id === 'string')
    : [];
  const mergedAchievements = Array.from(
    new Set([...localSave.claimedAchievements, ...cloudAchievements])
  ).slice(0, 25);

  const cloudStreak = sanitizeLoginStreakState(cloudData.loginStreak);
  const localStreak = sanitizeLoginStreakState(localSave.loginStreak);
  const mergedStreak: LoginStreakState =
    cloudStreak.totalDaysClaimed >= localStreak.totalDaysClaimed ? cloudStreak : localStreak;

  const rewardAdState = normalizeRewardAdState(
    cloudData.rewardAdDateKey,
    cloudData.rewardAdClaimsToday
  );

  const merged: SaveData = {
    ...localSave,
    bestScore: Math.max(localSave.bestScore, clampInt(cloudData.bestScore, 0, 50_000_000, 0)),
    totalCoins: Math.max(localSave.totalCoins, clampInt(cloudData.totalCoins, 0, 5_000_000, 0)),
    hoverboardCount: Math.max(
      localSave.hoverboardCount ?? 3,
      clampInt(cloudData.hoverboardCount, 0, 999, 3)
    ),
    ownedSkins,
    selectedSkinId: ownedSkins.includes(cloudSelected) ? cloudSelected : ownedSkins[0],
    careerStats: mergedCareer,
    claimedAchievements: mergedAchievements,
    loginStreak: mergedStreak,
  };

  return { merged, rewardAdState };
}

function getIdentity(user: User) {
  return {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName || (user.email ? user.email.split('@')[0] : 'Runner'),
    photoURL: user.photoURL ?? '',
  };
}

function toTimestampMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

function isTransientOfflineError(error: unknown): boolean {
  const code = (error as { code?: string })?.code ?? '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('network error')
  );
}

export async function syncUserProfileOnSignIn(
  user: User,
  localSave: SaveData
): Promise<{ save: SaveData; rewardAdState: RewardAdState }> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const identity = getIdentity(user);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const rewardAdState = normalizeRewardAdState('', 0);
      const payload = buildPlayerProfilePayload(identity, localSave, rewardAdState, true);
      await setDoc(userRef, payload);
      await syncLeaderboardEntry(user, localSave);
      return { save: localSave, rewardAdState };
    }

    const cloudData = snap.data() as Record<string, unknown>;
    const { merged, rewardAdState } = mergeCloudProfileIntoSave(localSave, cloudData);

    // Sync merged progress back cleanly
    const updatePayload = buildPlayerProfilePayload(identity, merged, rewardAdState, false);
    delete updatePayload.createdAt;
    await updateDoc(userRef, { ...updatePayload });
    await syncLeaderboardEntry(user, merged);
    return { save: merged, rewardAdState };
  } catch (error) {
    if (isTransientOfflineError(error)) {
      return { save: localSave, rewardAdState: normalizeRewardAdState('', 0) };
    }
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function syncLeaderboardEntry(user: User, save: SaveData): Promise<void> {
  if (save.bestScore <= 0) return;
  const lbPath = `leaderboard/${user.uid}`;
  const lbRef = doc(db, 'leaderboard', user.uid);
  const identity = getIdentity(user);

  try {
    const snap = await getDoc(lbRef);
    if (!snap.exists()) {
      const payload = buildLeaderboardPayload(identity, save, true);
      await setDoc(lbRef, payload);
    } else {
      const existing = snap.data() as Record<string, unknown>;
      const existingBest = typeof existing.bestScore === 'number' ? existing.bestScore : 0;
      const existingSkin = typeof existing.selectedSkinId === 'string' ? existing.selectedSkinId : '';
      const existingName = typeof existing.displayName === 'string' ? existing.displayName : '';
      if (
        save.bestScore > existingBest ||
        save.selectedSkinId !== existingSkin ||
        identity.displayName !== existingName
      ) {
        const updatePayload = buildLeaderboardPayload(identity, save, false);
        await updateDoc(lbRef, updatePayload);
      }
    }
  } catch (error) {
    if (isTransientOfflineError(error)) {
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, lbPath);
  }
}

export async function saveCloudProgress(
  user: User,
  save: SaveData,
  rewardAdState: RewardAdState
): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const identity = getIdentity(user);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const createPayload = buildPlayerProfilePayload(identity, save, rewardAdState, true);
      await setDoc(userRef, createPayload);
    } else {
      const updatePayload = buildPlayerProfilePayload(identity, save, rewardAdState, false);
      delete updatePayload.createdAt;
      await updateDoc(userRef, { ...updatePayload });
    }
    await syncLeaderboardEntry(user, save);
  } catch (error) {
    if (isTransientOfflineError(error)) {
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function fetchGlobalLeaderboard(maxEntries = 25): Promise<GlobalLeaderboardRecord[]> {
  const path = 'leaderboard';
  try {
    const q = query(
      collection(db, path),
      orderBy('bestScore', 'desc'),
      limit(Math.min(50, Math.max(1, maxEntries)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid ?? d.id),
        displayName: String(data.displayName ?? 'Runner'),
        bestScore: Number(data.bestScore ?? 0),
        bestDistance: Number(data.bestDistance ?? 0),
        highestLevel: Number(data.highestLevel ?? 1),
        selectedSkinId: String(data.selectedSkinId ?? 'iron_man'),
        updatedAtMs: toTimestampMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteLeaderboardEntry(targetUid: string): Promise<void> {
  const path = `leaderboard/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'leaderboard', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function submitFeedbackToOwner(
  user: User,
  input: {
    category: string;
    severity: string;
    summary: string;
    requestedChange: string;
    rawMessage: string;
    contextLabel: string;
  }
): Promise<string> {
  const feedbackId = `fb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `feedback/${feedbackId}`;
  const identity = getIdentity(user);

  try {
    // Ensure user profile exists to satisfy global consistency rule
    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      throw new Error('User profile not initialized yet.');
    }

    const payload = buildFeedbackPayload(identity, input);
    await setDoc(doc(db, 'feedback', feedbackId), payload);
    return feedbackId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchOwnerFeedbackInbox(maxItems = 50): Promise<CloudFeedbackRecord[]> {
  const path = 'feedback';
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(Math.min(100, Math.max(1, maxItems)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        authorUid: String(data.authorUid ?? ''),
        authorEmail: String(data.authorEmail ?? ''),
        authorName: String(data.authorName ?? 'Player'),
        category: (data.category as CloudFeedbackCategory) ?? 'Other',
        severity: (data.severity as CloudFeedbackSeverity) ?? 'medium',
        summary: String(data.summary ?? ''),
        requestedChange: String(data.requestedChange ?? ''),
        rawMessage: String(data.rawMessage ?? ''),
        contextLabel: String(data.contextLabel ?? ''),
        status: (data.status as CloudFeedbackStatus) ?? 'new',
        ownerNote: String(data.ownerNote ?? ''),
        createdAtMs: toTimestampMs(data.createdAt),
        updatedAtMs: toTimestampMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateFeedbackTriage(
  feedbackId: string,
  status: CloudFeedbackStatus,
  ownerNote: string
): Promise<void> {
  const path = `feedback/${feedbackId}`;
  try {
    await updateDoc(doc(db, 'feedback', feedbackId), {
      status,
      ownerNote: ownerNote.trim().slice(0, 400),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFeedbackItem(feedbackId: string): Promise<void> {
  const path = `feedback/${feedbackId}`;
  try {
    await deleteDoc(doc(db, 'feedback', feedbackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchOwnerStats(): Promise<OwnerDashboardStats> {
  try {
    const [usersCount, feedbackCount, lbCount] = await Promise.all([
      getCountFromServer(collection(db, 'users')),
      getCountFromServer(collection(db, 'feedback')),
      getCountFromServer(collection(db, 'leaderboard')),
    ]);
    return {
      totalPlayers: usersCount.data().count,
      totalFeedback: feedbackCount.data().count,
      leaderboardCount: lbCount.data().count,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}
