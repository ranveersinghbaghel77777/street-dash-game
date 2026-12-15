import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RewardedAdModal } from './components/AdBannerSlot';
import { DailyMissionsModal } from './components/DailyMissionsModal';
import { FeedbackChatbot } from './components/FeedbackChatbot';
import { GameOverModal } from './components/GameOverModal';
import { GoogleLoginGate } from './components/GoogleLoginGate';
import { HowToPlayModal } from './components/HowToPlayModal';
import { HudOverlay } from './components/HudOverlay';
import { LeaderboardModal, type LeaderboardTab } from './components/LeaderboardModal';
import { LoginStreakModal } from './components/LoginStreakModal';
import { OwnerAdminModal } from './components/OwnerAdminModal';
import { PauseModal } from './components/PauseModal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { SettingsModal } from './components/SettingsModal';
import { ShopModal } from './components/ShopModal';
import { TitleOverlay } from './components/TitleOverlay';
import { auth, googleProvider, isOwnerAccount } from './firebase';
import {
  fetchOwnerFeedbackInbox,
  MAX_REWARD_ADS_PER_DAY,
  normalizeRewardAdState,
  REWARD_AD_COINS,
  saveCloudProgress,
  syncUserProfileOnSignIn,
  type RewardAdState,
} from './game/CloudSync';
import {
  claimDailyAllCompleteBonus,
  claimDailyMissionReward,
  ensureDailyMissionsForDate,
  evaluateLiveCompletedMissions,
  getDailyMissionsSummary,
  getLocalDateKey,
} from './game/DailyMissions';
import { GameEngine } from './game/GameEngine';
import { InputHandler } from './game/InputHandler';
import { recordRunToSaveData } from './game/Leaderboard';
import {
  claimDailyLoginStreak,
  getLoginStreakView,
  type LoginStreakClaimResult,
} from './game/LoginStreak';
import { Renderer } from './game/Renderer';
import { SoundManager } from './game/SoundManager';
import { buyOrSelectSkin, StorageManager } from './game/Storage';
import type {
  AchievementDefinition,
  DailyMissionItem,
  GameSettings,
  HudSnapshot,
  ModalView,
  RunSummary,
  SaveData,
} from './game/types';

export default function App() {
  const storageRef = useRef<StorageManager | null>(null);
  if (!storageRef.current) {
    storageRef.current = new StorageManager();
  }

  const [saveData, setSaveData] = useState<SaveData>(() => storageRef.current!.load());
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [rewardAdState, setRewardAdState] = useState<RewardAdState>(() =>
    normalizeRewardAdState('', 0)
  );
  const [ownerUnreadFeedbackCount, setOwnerUnreadFeedbackCount] = useState(0);

  const [activeModal, setActiveModal] = useState<ModalView>('none');
  const [leaderboardTab, setLeaderboardTab] = useState<LeaderboardTab>('global');
  const [lastRunMeta, setLastRunMeta] = useState<{
    entryId: string | null;
    rank: number | null;
    newlyUnlocked: AchievementDefinition[];
    milestoneBonusCoins: number;
    newlyCompletedMissions: DailyMissionItem[];
  }>({
    entryId: null,
    rank: null,
    newlyUnlocked: [],
    milestoneBonusCoins: 0,
    newlyCompletedMissions: [],
  });
  const [shopBonusNote, setShopBonusNote] = useState<string | null>(null);
  const [missionClaimNote, setMissionClaimNote] = useState<string | null>(null);
  const [streakClaimResult, setStreakClaimResult] = useState<LoginStreakClaimResult | null>(null);
  const [missionToast, setMissionToast] = useState<DailyMissionItem | null>(null);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [pausedByFeedback, setPausedByFeedback] = useState(false);
  const midRunNotifiedRef = useRef<Set<string>>(new Set());
  const missionToastTimerRef = useRef<number | null>(null);
  const cloudSaveTimerRef = useRef<number | null>(null);

  const saveDataRef = useRef<SaveData>(saveData);
  saveDataRef.current = saveData;
  const currentUserRef = useRef<User | null>(currentUser);
  currentUserRef.current = currentUser;
  const rewardAdStateRef = useRef<RewardAdState>(rewardAdState);
  rewardAdStateRef.current = rewardAdState;
  const activeModalRef = useRef<ModalView>(activeModal);
  activeModalRef.current = activeModal;
  const isFeedbackOpenRef = useRef<boolean>(isFeedbackOpen);
  isFeedbackOpenRef.current = isFeedbackOpen;
  const pausedByFeedbackRef = useRef<boolean>(pausedByFeedback);
  pausedByFeedbackRef.current = pausedByFeedback;

  const engineRef = useRef<GameEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new GameEngine({
      bestScore: saveData.bestScore,
      totalCoins: saveData.totalCoins,
      hoverboardCount: saveData.hoverboardCount,
      wordHunt: saveData.wordHunt,
      worldTourCity: saveData.settings.worldTourCity ?? 'auto',
      snowfallMode: saveData.settings.snowfallMode ?? 'auto',
    });
  }

  const rendererRef = useRef<Renderer | null>(null);
  if (!rendererRef.current) {
    rendererRef.current = new Renderer();
  }

  const soundRef = useRef<SoundManager | null>(null);
  if (!soundRef.current) {
    soundRef.current = new SoundManager();
    soundRef.current.applySettings(saveData.settings);
  }

  const [hud, setHud] = useState<HudSnapshot>(() => engineRef.current!.getHudSnapshot());

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  // Sync document.body.dataset.state with the game state machine
  useEffect(() => {
    document.body.dataset.state = hud.gameState;
  }, [hud.gameState]);

  const applyLocalSave = useCallback((next: SaveData) => {
    saveDataRef.current = next;
    setSaveData(next);
    storageRef.current?.save(next);
    engineRef.current?.syncSavedMeta(next.bestScore, next.totalCoins, {
      hoverboardCount: next.hoverboardCount,
      wordHunt: next.wordHunt,
      worldTourCity: next.settings.worldTourCity ?? 'auto',
      snowfallMode: next.settings.snowfallMode ?? 'auto',
    });
    soundRef.current?.applySettings(next.settings);
  }, []);

  const scheduleCloudSync = useCallback(
    (nextSave: SaveData, nextAdState: RewardAdState, immediate = false) => {
      const user = currentUserRef.current;
      if (!user) return;
      if (cloudSaveTimerRef.current !== null) {
        window.clearTimeout(cloudSaveTimerRef.current);
        cloudSaveTimerRef.current = null;
      }
      const runSync = () => {
        const activeUser = currentUserRef.current;
        if (!activeUser) return;
        void saveCloudProgress(activeUser, nextSave, nextAdState).catch((err) => {
          console.error('Cloud save sync deferred:', err);
        });
      };
      if (immediate) {
        runSync();
      } else {
        cloudSaveTimerRef.current = window.setTimeout(runSync, 1200);
      }
    },
    []
  );

  const persistSave = useCallback(
    (next: SaveData, immediateCloud = false) => {
      applyLocalSave(next);
      scheduleCloudSync(next, rewardAdStateRef.current, immediateCloud);
    },
    [applyLocalSave, scheduleCloudSync]
  );

  // Subscribe to Firebase Google Auth state and sync player profile on sign-in
  useEffect(() => {
    let cancelled = false;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (cancelled) return;
      currentUserRef.current = user;
      setCurrentUser(user);
      setAuthReady(true);
      setAuthError(null);

      if (!user) {
        setOwnerUnreadFeedbackCount(0);
        setActiveModal('none');
        setIsFeedbackOpen(false);
        soundRef.current?.stopMusic();
        if (engineRef.current && engineRef.current.gameState !== 'title') {
          engineRef.current.goHome();
        }
        return;
      }

      void syncUserProfileOnSignIn(user, saveDataRef.current)
        .then(({ save: syncedSave, rewardAdState: syncedAds }) => {
          if (cancelled) return;
          applyLocalSave(syncedSave);
          rewardAdStateRef.current = syncedAds;
          setRewardAdState(syncedAds);
        })
        .catch((err) => {
          console.error('Could not sync player profile on sign-in:', err);
        });

      if (isOwnerAccount(user)) {
        void fetchOwnerFeedbackInbox(50)
          .then((rows) => {
            if (cancelled) return;
            setOwnerUnreadFeedbackCount(rows.filter((r) => r.status === 'new').length);
          })
          .catch(() => {
            // Non-blocking badge refresh
          });
      } else {
        setOwnerUnreadFeedbackCount(0);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      if (cloudSaveTimerRef.current !== null) {
        window.clearTimeout(cloudSaveTimerRef.current);
      }
    };
  }, [applyLocalSave]);

  const handleSignInWithGoogle = useCallback(async () => {
    soundRef.current?.unlock();
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Google sign-in popup was closed. Please try again to enter the game.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups for this site and tap again.');
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Network error while connecting to Google. Please check your internet connection.');
      } else {
        setAuthError('Could not complete Google Sign-In. Please try again.');
      }
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    soundRef.current?.playUiClick();
    soundRef.current?.stopMusic();
    try {
      await signOut(auth);
    } catch {
      // Ignore sign-out errors
    }
  }, []);

  const handleRunFinished = useCallback(
    (summary: RunSummary) => {
      soundRef.current?.stopMusic();
      const recorded = recordRunToSaveData(saveDataRef.current, summary);
      setLastRunMeta({
        entryId: recorded.entry.id,
        rank: recorded.rank,
        newlyUnlocked: recorded.newlyUnlocked,
        milestoneBonusCoins: recorded.milestoneBonusCoins,
        newlyCompletedMissions: recorded.newlyCompletedMissions,
      });
      setMissionToast(null);
      persistSave(recorded.next, true);
    },
    [persistSave]
  );

  const openLeaderboard = useCallback((tab: LeaderboardTab = 'global') => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    setLeaderboardTab(tab);
    setActiveModal('leaderboard');
  }, []);

  const openMissions = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    const todayKey = getLocalDateKey();
    const refreshed = ensureDailyMissionsForDate(saveDataRef.current.dailyMissions, todayKey);
    if (refreshed.dateKey !== saveDataRef.current.dailyMissions.dateKey) {
      persistSave({ ...saveDataRef.current, dailyMissions: refreshed });
    }
    setMissionClaimNote(null);
    setActiveModal('missions');
  }, [persistSave]);

  const openStreak = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    setStreakClaimResult(null);
    setActiveModal('streak');
  }, []);

  const openOwnerAdmin = useCallback(() => {
    if (!isOwnerAccount(currentUserRef.current)) return;
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    setActiveModal('owner_admin');
  }, []);

  const openRewardAd = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    setActiveModal('reward_ad');
  }, []);

  const handleClaimRewardAd = useCallback(() => {
    const todayKey = getLocalDateKey();
    const normalized = normalizeRewardAdState(
      rewardAdStateRef.current.dateKey,
      rewardAdStateRef.current.claimsToday,
      todayKey
    );
    if (normalized.claimsToday >= MAX_REWARD_ADS_PER_DAY) return;

    const nextAdState: RewardAdState = {
      dateKey: todayKey,
      claimsToday: normalized.claimsToday + 1,
    };
    rewardAdStateRef.current = nextAdState;
    setRewardAdState(nextAdState);

    const nextSave: SaveData = {
      ...saveDataRef.current,
      totalCoins: saveDataRef.current.totalCoins + REWARD_AD_COINS,
      careerStats: {
        ...saveDataRef.current.careerStats,
        lifetimeCoins: saveDataRef.current.careerStats.lifetimeCoins + REWARD_AD_COINS,
      },
    };
    soundRef.current?.playPowerUp('coin2x');
    applyLocalSave(nextSave);
    scheduleCloudSync(nextSave, nextAdState, true);
  }, [applyLocalSave, scheduleCloudSync]);

  const startRun = useCallback((skipCountdown = false) => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    setActiveModal('none');
    setShopBonusNote(null);
    setMissionClaimNote(null);
    setStreakClaimResult(null);
    setMissionToast(null);
    midRunNotifiedRef.current.clear();
    setLastRunMeta({
      entryId: null,
      rank: null,
      newlyUnlocked: [],
      milestoneBonusCoins: 0,
      newlyCompletedMissions: [],
    });
    engineRef.current?.startNewRun(skipCountdown);
    if (saveDataRef.current.settings.musicEnabled) {
      soundRef.current?.startMusic();
    }
  }, []);

  const pauseRun = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || engine.gameState !== 'playing') return;
    soundRef.current?.playUiClick();
    soundRef.current?.stopMusic();
    engine.pause();
  }, []);

  const resumeRun = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || engine.gameState !== 'paused') return;
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    engine.resume(false);
    if (saveDataRef.current.settings.musicEnabled) {
      soundRef.current?.startMusic();
    }
  }, []);

  const goHome = useCallback(() => {
    soundRef.current?.playUiClick();
    soundRef.current?.stopMusic();
    setActiveModal('none');
    setPausedByFeedback(false);
    engineRef.current?.goHome();
  }, []);

  const openFeedbackChat = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    const engine = engineRef.current;
    if (engine && engine.gameState === 'playing') {
      soundRef.current?.stopMusic();
      engine.pause();
      setPausedByFeedback(true);
    }
    setIsFeedbackOpen(true);
  }, []);

  const closeFeedbackChat = useCallback(() => {
    soundRef.current?.playUiClick();
    setIsFeedbackOpen(false);
    const engine = engineRef.current;
    if (pausedByFeedbackRef.current && engine && engine.gameState === 'paused') {
      setPausedByFeedback(false);
      soundRef.current?.unlock();
      engine.resume(false);
      if (saveDataRef.current.settings.musicEnabled) {
        soundRef.current?.startMusic();
      }
    } else {
      setPausedByFeedback(false);
    }
  }, []);

  // Mount Canvas game loop & unified InputHandler ONCE (decoupled from React HUD re-renders)
  useEffect(() => {
    const engine = engineRef.current!;
    const renderer = rendererRef.current!;
    const sound = soundRef.current!;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    engine.setCallbacks({
      onHudChange: (snapshot) => setHud(snapshot),
      onRunFinished: handleRunFinished,
      onProgressUpdate: ({ hoverboardCount, wordHunt }) => {
        const next: SaveData = {
          ...saveDataRef.current,
          hoverboardCount,
          wordHunt,
        };
        saveDataRef.current = next;
        setSaveData(next);
        storageRef.current?.save(next);
      },
      soundEvents: {
        onCoin: (streak) => sound.playCoin(streak),
        onJump: (superShoes) => sound.playJump(superShoes),
        onLand: (onTrainRoof) => sound.playLand(onTrainRoof),
        onFootstep: (onTrainRoof) => sound.playFootstep(onTrainRoof),
        onSlide: () => sound.playSlide(),
        onLane: () => sound.playLaneTick(),
        onStumble: () => sound.playStumble(),
        onCrash: () => sound.playCrash(),
        onShieldBreak: () => sound.playShieldBreak(),
        onPowerUp: (kind) => sound.playPowerUp(kind),
        onPowerUpEnd: () => sound.playPowerUpEnd(),
        onGameOver: () => sound.playGameOver(),
        onCountdown: (step) => sound.playCountdown(step),
        onTrainWarning: () => sound.playTrainWarning(),
        onTrainWhoosh: (oncoming) => sound.playTrainWhoosh(oncoming),
        onLevelUp: () => sound.playLevelUp(),
        onJumpCombo: (streak, multiplier) => sound.playJumpCombo(streak, multiplier),
        onGuardWhistle: () => sound.playGuardWhistle(),
        onPogoLaunch: () => sound.playPogoLaunch(),
        onMysteryBox: () => sound.playMysteryBox(),
        onWordLetter: (completed) => sound.playWordLetter(completed),
        onHoverboardActivate: () => sound.playHoverboardActivate(),
        onVibrate: (pattern) => sound.vibrate(pattern),
      },
    });

    // Guarantee Web Audio unlocks reliably on the very first user tap, click, or keypress
    const unlockOnGesture = () => {
      sound.unlock();
      if (engine.gameState === 'playing' && saveDataRef.current.settings.musicEnabled) {
        sound.startMusic();
      }
    };
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture, { passive: true });

    // ResizeObserver keeps Full-HD supersampled DPR & viewport bounds razor-sharp on 1x & Retina screens
    let cssW = stage.clientWidth || window.innerWidth;
    let cssH = stage.clientHeight || window.innerHeight;
    let dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2.5);

    const syncCanvasSize = () => {
      cssW = Math.max(240, stage.clientWidth || window.innerWidth);
      cssH = Math.max(320, stage.clientHeight || window.innerHeight);
      dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2.5);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    };
    syncCanvasSize();

    const ro = new ResizeObserver(syncCanvasSize);
    ro.observe(stage);

    // Unified touch swipe + double-tap hoverboard + keyboard input handler
    const input = new InputHandler({
      onSwipe: (action) => {
        sound.unlock();
        engine.queueAction(action);
      },
      onHoverboardTrigger: () => {
        sound.unlock();
        engine.triggerHoverboard();
      },
      onPauseToggle: () => {
        if (isFeedbackOpenRef.current) {
          sound.playUiClick();
          setIsFeedbackOpen(false);
          if (pausedByFeedbackRef.current && engine.gameState === 'paused') {
            setPausedByFeedback(false);
            sound.unlock();
            engine.resume(false);
            if (saveDataRef.current.settings.musicEnabled) {
              sound.startMusic();
            }
          } else {
            setPausedByFeedback(false);
          }
          return;
        }
        if (activeModalRef.current !== 'none') {
          sound.playUiClick();
          setActiveModal('none');
          return;
        }
        if (engine.gameState === 'playing') {
          sound.stopMusic();
          engine.pause();
        } else if (engine.gameState === 'paused') {
          sound.unlock();
          engine.resume(false);
          if (saveDataRef.current.settings.musicEnabled) {
            sound.startMusic();
          }
        }
      },
      onStartFromKey: () => {
        if (!currentUserRef.current) return;
        if (activeModalRef.current !== 'none' || isFeedbackOpenRef.current) return;
        sound.unlock();
        engine.startNewRun(false);
        if (saveDataRef.current.settings.musicEnabled) {
          sound.startMusic();
        }
      },
      onAutoPauseBackground: () => {
        if (engine.gameState === 'playing') {
          sound.stopMusic();
          engine.pause();
        }
      },
      isPlaying: () =>
        Boolean(currentUserRef.current) &&
        engine.gameState === 'playing' &&
        activeModalRef.current === 'none' &&
        !isFeedbackOpenRef.current,
      isTitleOrGameOver: () =>
        Boolean(currentUserRef.current) &&
        (engine.gameState === 'title' || engine.gameState === 'gameover') &&
        activeModalRef.current === 'none' &&
        !isFeedbackOpenRef.current,
    });
    const detachInput = input.attach(stage);

    // Support ?city=mumbai|tokyo|new_york, and ?snow=1|0 for instant theme preview
    const params = new URLSearchParams(window.location.search);
    const cityParam = params.get('city');
    if (cityParam === 'mumbai' || cityParam === 'tokyo' || cityParam === 'new_york' || cityParam === 'auto') {
      engine.worldTourCity = cityParam;
    }
    const snowParam = params.get('snow');
    if (snowParam === '1' || snowParam === 'on') {
      engine.snowfallMode = 'on';
    } else if (snowParam === '0' || snowParam === 'off') {
      engine.snowfallMode = 'off';
    }
    if (params.get('autostart') === '1' && currentUserRef.current) {
      engine.startNewRun(true);
      if (params.get('surfer') === '1') {
        engine.activatePowerUp('surfer');
      }
      if (params.get('pogo') === '1') {
        engine.activatePowerUp('pogo_stick');
      }
      if (params.get('hurdleCourse') === '1') {
        for (const o of engine.obstacles) {
          o.active = false;
          o.jumpCleared = false;
        }
        const zPositions = [18, 36, 54, 72];
        for (let i = 0; i < zPositions.length; i++) {
          const h = engine.obstacles[i];
          h.active = true;
          h.kind = 'hurdle';
          h.lane = 0;
          h.z = zPositions[i];
          h.length = 0.85;
          h.height = 0.9;
          h.bottomY = 0;
          h.hasHit = false;
          h.jumpCleared = false;
          h.speedMultiplier = 1;
        }
      }
    }

    let rafId = 0;
    let yieldTimer = 0;
    let disposed = false;
    let lastTime = performance.now();
    let needsStaticRedraw = true;
    let lastSkin = saveDataRef.current.selectedSkinId;
    let lastState = engine.gameState;
    let lastModal = activeModalRef.current;

    const scheduleNext = (renderMs: number, isTitle: boolean) => {
      if (disposed) return;
      if (isTitle) {
        const delay = Math.max(42, Math.min(80, Math.round(renderMs * 1.1)));
        yieldTimer = window.setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(frame);
        }, delay);
      } else if (renderMs > 12) {
        yieldTimer = window.setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(frame);
        }, Math.min(48, Math.round(renderMs * 0.75)));
      } else {
        rafId = requestAnimationFrame(frame);
      }
    };

    const frame = (now: number) => {
      if (disposed) return;
      const tStart = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;

      const skinNow = saveDataRef.current.selectedSkinId;
      const modalNow = activeModalRef.current;
      if (skinNow !== lastSkin || engine.gameState !== lastState || modalNow !== lastModal) {
        lastSkin = skinNow;
        lastState = engine.gameState;
        lastModal = modalNow;
        needsStaticRedraw = true;
      }

      const modalCovering = modalNow !== 'none';
      if (!modalCovering) {
        engine.update(rawDt);
      }

      const isStatic =
        modalCovering ||
        ((engine.gameState === 'paused' || engine.gameState === 'gameover') &&
          engine.shakeTrauma <= 0.001);

      let renderMs = 0;
      if (!isStatic || needsStaticRedraw) {
        needsStaticRedraw = false;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderer.render(ctx, cssW, cssH, engine, skinNow, now / 1000);
        ctx.restore();
        renderMs = performance.now() - tStart;
        renderer.reportFrameTime(renderMs);
      }

      scheduleNext(renderMs, engine.gameState === 'title' || isStatic);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (yieldTimer) window.clearTimeout(yieldTimer);
      ro.disconnect();
      detachInput();
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
      sound.stopMusic();
    };
  }, [handleRunFinished]);

  const handleSelectOrBuySkin = useCallback(
    (skinId: string) => {
      soundRef.current?.unlock();
      const result = buyOrSelectSkin(saveDataRef.current, skinId);
      if (result.status === 'purchased') {
        if (result.milestoneBonusCoins > 0) {
          soundRef.current?.playLevelUp();
          const title = result.newlyUnlocked[0]?.title ?? 'Milestone';
          setShopBonusNote(`${title} unlocked! +${result.milestoneBonusCoins} bonus coins`);
        } else {
          soundRef.current?.playPowerUp('score2x');
          setShopBonusNote(null);
        }
        persistSave(result.next);
      } else if (result.status === 'selected') {
        soundRef.current?.playUiClick();
        setShopBonusNote(null);
        persistSave(result.next);
      }
    },
    [persistSave]
  );

  const handleUpdateSettings = useCallback(
    (nextSettings: GameSettings) => {
      soundRef.current?.unlock();
      const next: SaveData = {
        ...saveDataRef.current,
        settings: nextSettings,
      };
      persistSave(next);
      soundRef.current?.playUiClick();
    },
    [persistSave]
  );

  // Pop a non-blocking HUD notification mid-run when the player finishes a daily mission goal
  useEffect(() => {
    if (hud.gameState !== 'playing' || hud.playPhase !== 'running') return;
    const newlyHit = evaluateLiveCompletedMissions(
      saveDataRef.current.dailyMissions,
      hud.liveRunMetrics
    );
    const unseen = newlyHit.find((m) => !midRunNotifiedRef.current.has(m.id));
    if (!unseen) return;

    for (const m of newlyHit) {
      midRunNotifiedRef.current.add(m.id);
    }
    soundRef.current?.playMissionComplete();
    setMissionToast(unseen);
    if (missionToastTimerRef.current !== null) {
      window.clearTimeout(missionToastTimerRef.current);
    }
    missionToastTimerRef.current = window.setTimeout(() => {
      setMissionToast(null);
      missionToastTimerRef.current = null;
    }, 3200);
  }, [hud.gameState, hud.playPhase, hud.liveRunMetrics]);

  useEffect(() => {
    return () => {
      if (missionToastTimerRef.current !== null) {
        window.clearTimeout(missionToastTimerRef.current);
      }
    };
  }, []);

  const handleClaimDailyMission = useCallback(
    (missionId: string) => {
      soundRef.current?.unlock();
      const result = claimDailyMissionReward(saveDataRef.current, missionId);
      if (result.claimedMission && result.rewardCoins > 0) {
        soundRef.current?.playPowerUp('coin2x');
        setMissionClaimNote(
          `${result.claimedMission.title} claimed! +${result.rewardCoins} bonus coins`
        );
        persistSave(result.next);
      }
    },
    [persistSave]
  );

  const handleClaimDailyAllBonus = useCallback(() => {
    soundRef.current?.unlock();
    const result = claimDailyAllCompleteBonus(saveDataRef.current);
    if (result.claimed && result.rewardCoins > 0) {
      soundRef.current?.playLevelUp();
      setMissionClaimNote(`Daily Streak Bonus claimed! +${result.rewardCoins} bonus coins`);
      persistSave(result.next);
    }
  }, [persistSave]);

  const handleClaimLoginStreak = useCallback(() => {
    soundRef.current?.unlock();
    const result = claimDailyLoginStreak(saveDataRef.current);
    if (result.claimed) {
      if (result.unlockedSkin || result.dayNumber === 7 || result.milestoneBonusCoins > 0) {
        soundRef.current?.playLevelUp();
      } else {
        soundRef.current?.playPowerUp('coin2x');
      }
      setStreakClaimResult(result);
      persistSave(result.next);
    }
  }, [persistSave]);

  const handleEquipStreakSkin = useCallback(
    (skinId: string) => {
      soundRef.current?.unlock();
      const result = buyOrSelectSkin(saveDataRef.current, skinId);
      if (result.status === 'selected') {
        soundRef.current?.playUiClick();
        persistSave(result.next);
      }
    },
    [persistSave]
  );

  const handleResetProgress = useCallback(() => {
    soundRef.current?.playUiClick();
    const fresh = storageRef.current!.reset();
    setStreakClaimResult(null);
    persistSave(fresh);
  }, [persistSave]);

  const missionSummary = getDailyMissionsSummary(saveData.dailyMissions);
  const loginStreakView = getLoginStreakView(saveData.loginStreak, saveData.ownedSkins);
  const isOwner = isOwnerAccount(currentUser);
  const normalizedAdState = normalizeRewardAdState(
    rewardAdState.dateKey,
    rewardAdState.claimsToday
  );
  const rewardAdsRemaining = Math.max(0, MAX_REWARD_ADS_PER_DAY - normalizedAdState.claimsToday);
  const playerDisplayName =
    currentUser?.displayName ||
    (currentUser?.email ? currentUser.email.split('@')[0] : 'Runner');

  return (
    <main
      ref={stageRef}
      data-testid="game-stage"
      data-phase={hud.playPhase}
      className="relative h-full w-full overflow-hidden bg-[#121728]"
    >
      {/* Isolated Full-Viewport Gameplay Canvas */}
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        className="block h-full w-full"
        aria-label="Street Dash 3-lane endless runner canvas"
      />

      {/* PWA Offline Status Toast */}
      <OfflineIndicator />

      {/* Mandatory Google Sign-In Gate */}
      {!currentUser && (
        <GoogleLoginGate
          isLoadingAuth={!authReady}
          isSigningIn={isSigningIn}
          authError={authError}
          onSignInWithGoogle={() => void handleSignInWithGoogle()}
        />
      )}

      {/* Home / Title Screen */}
      {currentUser && hud.gameState === 'title' && activeModal === 'none' && (
        <TitleOverlay
          bestScore={saveData.bestScore}
          totalCoins={saveData.totalCoins}
          claimableMissionsCount={missionSummary.totalClaimableCount}
          canClaimLoginStreak={loginStreakView.canClaimToday}
          loginStreakCount={loginStreakView.effectiveCurrentStreak}
          playerName={playerDisplayName}
          playerEmail={currentUser.email ?? ''}
          isOwner={isOwner}
          ownerUnreadFeedbackCount={ownerUnreadFeedbackCount}
          rewardAdsRemaining={rewardAdsRemaining}
          onPlay={() => startRun(false)}
          onOpenStreak={openStreak}
          onOpenMissions={openMissions}
          onOpenShop={() => {
            soundRef.current?.unlock();
            soundRef.current?.playUiClick();
            setActiveModal('shop');
          }}
          onOpenLeaderboard={() => openLeaderboard('global')}
          onOpenSettings={() => {
            soundRef.current?.unlock();
            soundRef.current?.playUiClick();
            setActiveModal('settings');
          }}
          onOpenHowTo={() => {
            soundRef.current?.unlock();
            soundRef.current?.playUiClick();
            setActiveModal('howto');
          }}
          onOpenOwnerAdmin={openOwnerAdmin}
          onOpenRewardAd={openRewardAd}
          onSignOut={() => void handleSignOut()}
        />
      )}

      {/* Playing HUD & Countdown */}
      {currentUser && hud.gameState === 'playing' && (
        <HudOverlay
          hud={hud}
          missionToast={missionToast}
          onPause={pauseRun}
          onActivateHoverboard={() => {
            soundRef.current?.unlock();
            engineRef.current?.triggerHoverboard();
          }}
        />
      )}

      {/* Pause Modal (hidden while paused exclusively to chat with the Feedback Assistant) */}
      {currentUser && hud.gameState === 'paused' && !(isFeedbackOpen && pausedByFeedback) && (
        <PauseModal
          score={hud.score}
          runCoins={hud.runCoins}
          onResume={resumeRun}
          onRestart={() => startRun(false)}
          onHome={goHome}
        />
      )}

      {/* Game Over Modal */}
      {currentUser && hud.gameState === 'gameover' && hud.runSummary && activeModal === 'none' && (
        <GameOverModal
          summary={hud.runSummary}
          runRank={lastRunMeta.rank}
          newlyUnlocked={lastRunMeta.newlyUnlocked}
          milestoneBonusCoins={lastRunMeta.milestoneBonusCoins}
          newlyCompletedMissions={lastRunMeta.newlyCompletedMissions}
          claimableMissionCount={missionSummary.totalClaimableCount}
          claimableMissionCoins={missionSummary.totalClaimableCoins}
          rewardAdsRemaining={rewardAdsRemaining}
          onPlayAgain={() => startRun(false)}
          onOpenMissions={openMissions}
          onOpenLeaderboard={(tab) => openLeaderboard(tab ?? 'global')}
          onOpenRewardAd={openRewardAd}
          onHome={goHome}
        />
      )}

      {/* Secondary Home Modals: Streak, Missions, Shop, Settings, How to Play, Leaderboard, Owner Admin, Reward Ad */}
      {currentUser && activeModal === 'streak' && (
        <LoginStreakModal
          loginStreak={saveData.loginStreak}
          ownedSkins={saveData.ownedSkins}
          selectedSkinId={saveData.selectedSkinId}
          totalCoins={saveData.totalCoins}
          recentClaim={streakClaimResult}
          onClaimToday={handleClaimLoginStreak}
          onEquipSkin={handleEquipStreakSkin}
          onStartRun={hud.gameState === 'title' ? () => startRun(false) : undefined}
          onClose={() => {
            soundRef.current?.playUiClick();
            setStreakClaimResult(null);
            setActiveModal('none');
          }}
        />
      )}

      {currentUser && activeModal === 'missions' && (
        <DailyMissionsModal
          dailyMissions={saveData.dailyMissions}
          totalCoins={saveData.totalCoins}
          recentClaimNote={missionClaimNote}
          onClaimMission={handleClaimDailyMission}
          onClaimAllBonus={handleClaimDailyAllBonus}
          onStartRun={hud.gameState === 'title' ? () => startRun(false) : undefined}
          onClose={() => {
            soundRef.current?.playUiClick();
            setMissionClaimNote(null);
            setActiveModal('none');
          }}
        />
      )}

      {currentUser && activeModal === 'shop' && (
        <ShopModal
          totalCoins={saveData.totalCoins}
          ownedSkins={saveData.ownedSkins}
          selectedSkinId={saveData.selectedSkinId}
          recentBonusNote={shopBonusNote}
          onSelectOrBuy={handleSelectOrBuySkin}
          onClose={() => {
            soundRef.current?.playUiClick();
            setShopBonusNote(null);
            setActiveModal('none');
          }}
        />
      )}

      {currentUser && activeModal === 'settings' && (
        <SettingsModal
          settings={saveData.settings}
          onUpdateSettings={handleUpdateSettings}
          onResetProgress={handleResetProgress}
          onClose={() => {
            soundRef.current?.playUiClick();
            setActiveModal('none');
          }}
        />
      )}

      {currentUser && activeModal === 'howto' && (
        <HowToPlayModal
          onClose={() => {
            soundRef.current?.playUiClick();
            setActiveModal('none');
          }}
        />
      )}

      {currentUser && activeModal === 'leaderboard' && (
        <LeaderboardModal
          saveData={saveData}
          initialTab={leaderboardTab}
          highlightRunId={lastRunMeta.entryId}
          currentUserUid={currentUser.uid}
          isOwner={isOwner}
          onStartRun={hud.gameState === 'title' ? () => startRun(false) : undefined}
          onClose={() => {
            soundRef.current?.playUiClick();
            setActiveModal('none');
          }}
        />
      )}

      {currentUser && activeModal === 'owner_admin' && isOwner && (
        <OwnerAdminModal
          onClose={() => {
            soundRef.current?.playUiClick();
            setActiveModal('none');
            void fetchOwnerFeedbackInbox(50)
              .then((rows) => setOwnerUnreadFeedbackCount(rows.filter((r) => r.status === 'new').length))
              .catch(() => {});
          }}
        />
      )}

      {currentUser && activeModal === 'reward_ad' && (
        <RewardedAdModal
          claimsToday={normalizedAdState.claimsToday}
          onClaimReward={handleClaimRewardAd}
          onClose={() => {
            soundRef.current?.playUiClick();
            setActiveModal('none');
          }}
        />
      )}

      {/* Proactive In-Game Feedback Chatbot (for signed-in players; forwards to Game Owner's cloud inbox) */}
      {currentUser && activeModal === 'none' && (
        <FeedbackChatbot
          hud={hud}
          selectedSkinId={saveData.selectedSkinId}
          currentUser={currentUser}
          isOpen={isFeedbackOpen}
          pausedByChat={pausedByFeedback}
          lastRunId={lastRunMeta.entryId}
          onOpen={openFeedbackChat}
          onClose={closeFeedbackChat}
        />
      )}
    </main>
  );
}
