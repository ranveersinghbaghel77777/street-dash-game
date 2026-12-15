import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildFeedbackPayload,
  buildLeaderboardPayload,
  buildPlayerProfilePayload,
  isSafeDocumentId,
  MAX_REWARD_ADS_PER_DAY,
  mergeCloudProfileIntoSave,
  normalizeRewardAdState,
} from './CloudSync';
import { createDefaultSaveData } from './Storage';

describe('CloudSync anti-cheat sanitizers and profile merge', () => {
  it('validates safe Firestore document IDs and rejects traversal or invalid characters', () => {
    assert.equal(isSafeDocumentId('user_abc-123'), true);
    assert.equal(isSafeDocumentId('../admins/evil'), false);
    assert.equal(isSafeDocumentId('user/subdoc'), false);
    assert.equal(isSafeDocumentId(''), false);
    assert.equal(isSafeDocumentId('a'.repeat(129)), false);
  });

  it('clamps out-of-bounds cheated numbers, strips invalid skins, and blocks javascript: photoURLs', () => {
    const save = createDefaultSaveData();
    save.bestScore = 999_999_999;
    save.totalCoins = -500;
    save.hoverboardCount = 99999;
    save.ownedSkins = ['iron_man', 'hacked_god_skin', 'spider_man'];
    save.selectedSkinId = 'hacked_god_skin';

    const payload = buildPlayerProfilePayload(
      {
        uid: 'uid_123',
        email: 'player@gmail.com',
        displayName: '   ',
        photoURL: 'javascript:alert(1)',
      },
      save,
      { dateKey: '2026-12-14', claimsToday: 99 },
      true
    );

    assert.equal(payload.bestScore, 50_000_000);
    assert.equal(payload.totalCoins, 0);
    assert.equal(payload.hoverboardCount, 999);
    assert.equal(payload.displayName, 'Runner');
    assert.equal(payload.photoURL, '');
    assert.deepEqual(payload.ownedSkins, ['iron_man', 'spider_man']);
    assert.equal(payload.selectedSkinId, 'iron_man');
    assert.ok(payload.rewardAdClaimsToday <= MAX_REWARD_ADS_PER_DAY);
    assert.ok(payload.createdAt, 'createdAt should be present on create');
  });

  it('resets daily rewarded ad counter when date rolls over and enforces daily max', () => {
    const stale = normalizeRewardAdState('2026-12-01', 5, '2026-12-14');
    assert.equal(stale.dateKey, '2026-12-14');
    assert.equal(stale.claimsToday, 0);

    const capped = normalizeRewardAdState('2026-12-14', 42, '2026-12-14');
    assert.equal(capped.claimsToday, MAX_REWARD_ADS_PER_DAY);
  });

  it('keeps leaderboard payload strictly non-PII and bounded', () => {
    const save = createDefaultSaveData();
    save.bestScore = 12_450;
    save.careerStats.bestRunDistance = 1800;
    save.careerStats.highestLevel = 7;

    const lb = buildLeaderboardPayload(
      { uid: 'uid_lb_1', displayName: 'Aarav' },
      save,
      true
    );

    assert.equal('email' in lb, false);
    assert.equal(lb.uid, 'uid_lb_1');
    assert.equal(lb.displayName, 'Aarav');
    assert.equal(lb.bestScore, 12_450);
    assert.equal(lb.bestDistance, 1800);
    assert.equal(lb.highestLevel, 7);
  });

  it('builds valid feedback payload with status=new and empty ownerNote', () => {
    const fb = buildFeedbackPayload(
      { uid: 'u1', email: 'fan@gmail.com', displayName: 'Rohit' },
      {
        category: 'UnknownInvalidCategory',
        severity: 'extreme',
        summary: 'Trains feel fast on level 3',
        requestedChange: 'Slightly widen jump window',
        rawMessage: 'Level 3 trains come too fast',
        contextLabel: 'Mumbai Central · 450m',
      }
    );

    assert.equal(fb.authorUid, 'u1');
    assert.equal(fb.authorEmail, 'fan@gmail.com');
    assert.equal(fb.category, 'Other');
    assert.equal(fb.severity, 'medium');
    assert.equal(fb.status, 'new');
    assert.equal(fb.ownerNote, '');
  });

  it('merges cloud profile with local save preserving highest scores, coins, and unlocked skins', () => {
    const local = createDefaultSaveData();
    local.bestScore = 8000;
    local.totalCoins = 450;
    local.ownedSkins = ['iron_man', 'hulk'];
    local.careerStats.totalRuns = 3;

    const { merged } = mergeCloudProfileIntoSave(local, {
      bestScore: 15_200,
      totalCoins: 300,
      hoverboardCount: 7,
      ownedSkins: ['iron_man', 'spider_man', 'invalid_skin'],
      selectedSkinId: 'spider_man',
      careerStats: {
        totalRuns: 10,
        totalDistance: 9000,
        lifetimeCoins: 1500,
        bestRunCoins: 240,
        bestRunDistance: 2100,
        highestLevel: 6,
      },
      claimedAchievements: ['first_run'],
      rewardAdDateKey: '2026-12-14',
      rewardAdClaimsToday: 2,
    });

    assert.equal(merged.bestScore, 15_200);
    assert.equal(merged.totalCoins, 450);
    assert.equal(merged.hoverboardCount, 7);
    assert.equal(merged.selectedSkinId, 'spider_man');
    assert.deepEqual(merged.ownedSkins.sort(), ['hulk', 'iron_man', 'spider_man']);
    assert.equal(merged.careerStats.totalRuns, 10);
    assert.equal(merged.careerStats.highestLevel, 6);
  });
});
