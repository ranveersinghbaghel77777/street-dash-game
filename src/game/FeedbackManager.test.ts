import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialFeedbackState,
  evaluateProactiveCheckIn,
  FeedbackStorage,
  formatFeedbackNotesForExport,
  PROACTIVE_FIRST_PING_SECONDS,
  PROACTIVE_REPEAT_COOLDOWN_SECONDS,
  type ProactiveEvaluationInput,
} from './FeedbackManager';
import type { KeyValueStore } from './Storage';

function createMemoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

function makeEvalInput(overrides: Partial<ProactiveEvaluationInput> = {}): ProactiveEvaluationInput {
  return {
    gameState: 'playing',
    playPhase: 'running',
    activePlaySeconds: 0,
    distance: 0,
    level: 1,
    stumbleCount: 0,
    proactiveEnabled: true,
    isChatOpen: false,
    hasActiveBubble: false,
    lastPromptAtPlaySec: -1,
    lastStumblePrompted: 0,
    lastLevelPrompted: 1,
    lastPromptId: null,
    gameoverRunId: null,
    lastGameoverPromptedRunId: null,
    ...overrides,
  };
}

test('proactive feedback chatbot never fires arrival popups on title screen, countdown, or while paused/open', () => {
  assert.equal(evaluateProactiveCheckIn(makeEvalInput({ gameState: 'title', activePlaySeconds: 60 })), null);
  assert.equal(evaluateProactiveCheckIn(makeEvalInput({ gameState: 'paused', activePlaySeconds: 60 })), null);
  assert.equal(
    evaluateProactiveCheckIn(makeEvalInput({ playPhase: 'countdown', activePlaySeconds: 60 })),
    null
  );
  assert.equal(
    evaluateProactiveCheckIn(makeEvalInput({ isChatOpen: true, activePlaySeconds: 60 })),
    null
  );
  assert.equal(
    evaluateProactiveCheckIn(makeEvalInput({ proactiveEnabled: false, activePlaySeconds: 60 })),
    null
  );
  assert.equal(
    evaluateProactiveCheckIn(makeEvalInput({ activePlaySeconds: PROACTIVE_FIRST_PING_SECONDS - 1 })),
    null
  );
});

test('proactive feedback chatbot triggers mid-run check-in after dwell threshold, respects cooldown, and reacts to stumbles/level-ups/gameover', () => {
  // 1. First mid-run check-in once active play reaches PROACTIVE_FIRST_PING_SECONDS
  const first = evaluateProactiveCheckIn(
    makeEvalInput({ activePlaySeconds: PROACTIVE_FIRST_PING_SECONDS, distance: 200 })
  );
  assert.ok(first !== null, 'Expected first mid-run check-in');
  assert.equal(first.reason, 'mid_run');
  assert.ok(first.quickReplies.length >= 2);

  // 2. Immediately after prompt, cooldown suppresses duplicate ping
  assert.equal(
    evaluateProactiveCheckIn(
      makeEvalInput({
        activePlaySeconds: PROACTIVE_FIRST_PING_SECONDS + 10,
        lastPromptAtPlaySec: PROACTIVE_FIRST_PING_SECONDS,
        lastPromptId: first.id,
      })
    ),
    null
  );

  // 3. Stumble check-in fires after short 16s gap when stumbleCount increments
  const stumblePing = evaluateProactiveCheckIn(
    makeEvalInput({
      activePlaySeconds: PROACTIVE_FIRST_PING_SECONDS + 17,
      lastPromptAtPlaySec: PROACTIVE_FIRST_PING_SECONDS,
      stumbleCount: 1,
      lastStumblePrompted: 0,
    })
  );
  assert.ok(stumblePing !== null);
  assert.equal(stumblePing.reason, 'stumble');

  // 4. Level-up check-in fires on Level 2+
  const levelPing = evaluateProactiveCheckIn(
    makeEvalInput({
      activePlaySeconds: 60,
      lastPromptAtPlaySec: 30,
      level: 2,
      lastLevelPrompted: 1,
    })
  );
  assert.ok(levelPing !== null);
  assert.equal(levelPing.reason, 'level_up');

  // 5. Periodic repeat check-in avoids immediately repeating the same prompt id
  const repeatPing = evaluateProactiveCheckIn(
    makeEvalInput({
      activePlaySeconds: PROACTIVE_FIRST_PING_SECONDS + PROACTIVE_REPEAT_COOLDOWN_SECONDS,
      lastPromptAtPlaySec: PROACTIVE_FIRST_PING_SECONDS,
      lastPromptId: first.id,
      distance: 200,
    })
  );
  assert.ok(repeatPing !== null);
  assert.equal(repeatPing.reason, 'mid_run');
  assert.notEqual(repeatPing.id, first.id);

  // 6. Game Over triggers once per unique run ID
  const goPing = evaluateProactiveCheckIn(
    makeEvalInput({
      gameState: 'gameover',
      playPhase: 'idle',
      gameoverRunId: 'run-42',
      lastGameoverPromptedRunId: null,
    })
  );
  assert.ok(goPing !== null);
  assert.equal(goPing.reason, 'gameover');

  assert.equal(
    evaluateProactiveCheckIn(
      makeEvalInput({
        gameState: 'gameover',
        playPhase: 'idle',
        gameoverRunId: 'run-42',
        lastGameoverPromptedRunId: 'run-42',
      })
    ),
    null
  );
});

test('FeedbackStorage persists chat history, saved change notes, proactive toggle, and recovers from corrupted data', () => {
  const mem = createMemoryStore();
  const storage = new FeedbackStorage(mem);

  const initial = storage.load();
  assert.equal(initial.proactiveEnabled, true);
  assert.equal(initial.messages.length, 1);
  assert.equal(initial.notes.length, 0);

  const updated = {
    ...createInitialFeedbackState(),
    proactiveEnabled: false,
    notes: [
      {
        id: 'note-1',
        createdAt: 1700000000000,
        category: 'Controls' as const,
        severity: 'high' as const,
        summary: 'Swipe response feels slightly delayed',
        requestedChange: 'Lower swipe distance threshold for quicker lane switching',
        rawUserMessage: 'Swipe thoda slow lag raha hai',
        contextLabel: 'Mumbai Express · 180m · LV 1',
      },
    ],
  };
  storage.save(updated);

  const reloaded = storage.load();
  assert.equal(reloaded.proactiveEnabled, false);
  assert.equal(reloaded.notes.length, 1);
  assert.equal(reloaded.notes[0].category, 'Controls');

  const exported = formatFeedbackNotesForExport(reloaded.notes);
  assert.match(exported, /\[Controls · HIGH\]/);
  assert.match(exported, /Lower swipe distance threshold/);

  // Corrupted storage falls back cleanly
  mem.setItem('street_dash_feedback_v1', '{broken-json');
  const recovered = storage.load();
  assert.equal(recovered.proactiveEnabled, true);
  assert.equal(recovered.messages.length, 1);
});
