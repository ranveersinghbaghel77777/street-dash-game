import type { KeyValueStore } from './Storage';
import type { GameState, PlayPhase } from './types';

export type FeedbackCategory = 'Controls' | 'Camera' | 'Visuals' | 'Gameplay' | 'Feature' | 'Other';
export type FeedbackSeverity = 'low' | 'medium' | 'high';
export type ProactiveTriggerReason = 'mid_run' | 'stumble' | 'level_up' | 'gameover';

export interface FeedbackChatMessage {
  id: string;
  role: 'bot' | 'user';
  text: string;
  timestamp: number;
  suggestions?: string[];
  linkedNoteId?: string;
}

export interface SavedFeedbackNote {
  id: string;
  createdAt: number;
  category: FeedbackCategory;
  severity: FeedbackSeverity;
  summary: string;
  requestedChange: string;
  rawUserMessage: string;
  contextLabel: string;
}

export interface FeedbackState {
  messages: FeedbackChatMessage[];
  notes: SavedFeedbackNote[];
  proactiveEnabled: boolean;
}

export interface ProactiveCheckIn {
  id: string;
  reason: ProactiveTriggerReason;
  promptText: string;
  quickReplies: string[];
}

export interface ProactiveEvaluationInput {
  gameState: GameState;
  playPhase: PlayPhase;
  activePlaySeconds: number;
  distance: number;
  level: number;
  stumbleCount: number;
  proactiveEnabled: boolean;
  isChatOpen: boolean;
  hasActiveBubble: boolean;
  lastPromptAtPlaySec: number;
  lastStumblePrompted: number;
  lastLevelPrompted: number;
  lastPromptId: string | null;
  gameoverRunId: string | null;
  lastGameoverPromptedRunId: string | null;
}

export const FEEDBACK_STORAGE_KEY = 'street_dash_feedback_v1';
export const PROACTIVE_FIRST_PING_SECONDS = 12;
export const PROACTIVE_REPEAT_COOLDOWN_SECONDS = 38;

const MID_RUN_PROMPTS: ReadonlyArray<{ id: string; text: string; quickReplies: string[] }> = [
  {
    id: 'mid_feel',
    text: 'Khelne mein kaisa lag raha hai? Kya cheez theek nahi lag rahi ya kya change karoon?',
    quickReplies: ['Controls slow lag rahe', 'Camera angle change karo', 'Sab mast hai!'],
  },
  {
    id: 'mid_visuals',
    text: 'Trains, buildings aur speed theek lag rahi hai? Koi visual glitch ya naya idea hai?',
    quickReplies: ['Train graphics sudharo', 'Speed thodi kam karo', 'Naya feature chahiye'],
  },
  {
    id: 'mid_obstacles',
    text: 'Obstacles aur jump timing theek lag rahi hai? Batao kya aur better kar sakte hain!',
    quickReplies: ['Jump timing adjust karo', 'More power-ups chahiye', 'Sab smooth hai'],
  },
];

const STUMBLE_PROMPT = {
  id: 'stumble_check',
  text: 'Abhi stumble hua! Kya controls, lane switch ya obstacle distance mein kuch change chahiye?',
  quickReplies: ['Lane switch fast karo', 'Obstacle gap badhao', 'Meri galti thi'],
};

const LEVEL_UP_PROMPT = {
  id: 'level_up_check',
  text: 'Naya level unlock! Yahan tak kya theek nahi laga aur aage kya naya add karein?',
  quickReplies: ['Naya city theme chahiye', 'Speed balance karo', 'Super fun chal raha'],
};

const GAMEOVER_PROMPT = {
  id: 'gameover_check',
  text: 'Run khatam! Is run mein kya cheez theek nahi lagi ya kya change chahiye?',
  quickReplies: ['Collision fair karo', 'Camera aur clear karo', 'Naya power-up add karo'],
};

export function createInitialFeedbackState(): FeedbackState {
  return {
    messages: [
      {
        id: 'welcome-bot',
        role: 'bot',
        text: 'Namaste! Main aapka Street Dash Feedback Assistant hoon. Khelte waqt jo bhi cheez theek na lage — controls, camera, trains ya naya feature — yahan batao, main sab note kar loonga!',
        timestamp: Date.now(),
        suggestions: ['Controls improve karo', 'Graphics / Trains issue', 'Naya feature idea'],
      },
    ],
    notes: [],
    proactiveEnabled: true,
  };
}

/**
 * Pure, deterministic evaluator deciding whether the Feedback Chatbot should proactively
 * ping the player right now during gameplay (or right after a run ends).
 * Never fires on the initial title screen or while the chat drawer is already open.
 */
export function evaluateProactiveCheckIn(input: ProactiveEvaluationInput): ProactiveCheckIn | null {
  if (!input.proactiveEnabled || input.isChatOpen || input.hasActiveBubble) {
    return null;
  }

  // Never show arrival popups on the Title screen or while Paused
  if (input.gameState === 'title' || input.gameState === 'paused') {
    return null;
  }

  // Post-run check-in on Game Over (once per unique run)
  if (input.gameState === 'gameover') {
    if (input.gameoverRunId && input.gameoverRunId !== input.lastGameoverPromptedRunId) {
      return {
        id: `${GAMEOVER_PROMPT.id}:${input.gameoverRunId}`,
        reason: 'gameover',
        promptText: GAMEOVER_PROMPT.text,
        quickReplies: [...GAMEOVER_PROMPT.quickReplies],
      };
    }
    return null;
  }

  // Only trigger mid-run prompts while actively running (never during 3-2-1 countdown or dying)
  if (input.gameState !== 'playing' || input.playPhase !== 'running') {
    return null;
  }

  // Respect minimum dwell time before the very first proactive ping
  if (input.activePlaySeconds < PROACTIVE_FIRST_PING_SECONDS) {
    return null;
  }

  const secondsSinceLast =
    input.lastPromptAtPlaySec < 0
      ? Number.POSITIVE_INFINITY
      : input.activePlaySeconds - input.lastPromptAtPlaySec;

  // Priority 1: Player stumbled during run (shortened 16s cooldown so it feels timely)
  if (input.stumbleCount > input.lastStumblePrompted && secondsSinceLast >= 16) {
    return {
      id: `${STUMBLE_PROMPT.id}:${input.stumbleCount}`,
      reason: 'stumble',
      promptText: STUMBLE_PROMPT.text,
      quickReplies: [...STUMBLE_PROMPT.quickReplies],
    };
  }

  // Priority 2: Player reached a new level >= 2
  if (input.level >= 2 && input.level > input.lastLevelPrompted && secondsSinceLast >= 18) {
    return {
      id: `${LEVEL_UP_PROMPT.id}:${input.level}`,
      reason: 'level_up',
      promptText: LEVEL_UP_PROMPT.text,
      quickReplies: [...LEVEL_UP_PROMPT.quickReplies],
    };
  }

  // Priority 3: Periodic mid-run check-in while playing
  if (secondsSinceLast >= PROACTIVE_REPEAT_COOLDOWN_SECONDS) {
    const candidates = MID_RUN_PROMPTS.filter((p) => p.id !== input.lastPromptId);
    const pool = candidates.length > 0 ? candidates : MID_RUN_PROMPTS;
    const idx = Math.floor(input.distance / 120) % pool.length;
    const chosen = pool[idx];
    return {
      id: chosen.id,
      reason: 'mid_run',
      promptText: chosen.text,
      quickReplies: [...chosen.quickReplies],
    };
  }

  return null;
}

export function formatFeedbackNotesForExport(notes: readonly SavedFeedbackNote[]): string {
  if (notes.length === 0) {
    return 'No saved feedback notes yet.';
  }
  return notes
    .map((n, idx) => {
      const dateStr = new Date(n.createdAt).toLocaleString();
      return `${idx + 1}. [${n.category} · ${n.severity.toUpperCase()}] ${n.summary}\n   Change: ${n.requestedChange}\n   Context: ${n.contextLabel} (${dateStr})`;
    })
    .join('\n\n');
}

export class FeedbackStorage {
  private readonly store: KeyValueStore | null;

  constructor(store?: KeyValueStore | null) {
    if (store !== undefined) {
      this.store = store;
    } else if (typeof window !== 'undefined' && window.localStorage) {
      this.store = window.localStorage;
    } else {
      this.store = null;
    }
  }

  public load(): FeedbackState {
    const fallback = createInitialFeedbackState();
    if (!this.store) return fallback;
    try {
      const raw = this.store.getItem(FEEDBACK_STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<FeedbackState>;
      const messages =
        Array.isArray(parsed.messages) && parsed.messages.length > 0
          ? parsed.messages
              .filter(
                (m): m is FeedbackChatMessage =>
                  Boolean(m) &&
                  typeof m.id === 'string' &&
                  (m.role === 'bot' || m.role === 'user') &&
                  typeof m.text === 'string' &&
                  typeof m.timestamp === 'number'
              )
              .slice(-40)
          : fallback.messages;
      const notes = Array.isArray(parsed.notes)
        ? parsed.notes
            .filter(
              (n): n is SavedFeedbackNote =>
                Boolean(n) &&
                typeof n.id === 'string' &&
                typeof n.summary === 'string' &&
                typeof n.requestedChange === 'string'
            )
            .slice(-50)
        : [];
      return {
        messages,
        notes,
        proactiveEnabled:
          typeof parsed.proactiveEnabled === 'boolean' ? parsed.proactiveEnabled : true,
      };
    } catch {
      return fallback;
    }
  }

  public save(state: FeedbackState): void {
    if (!this.store) return;
    try {
      const trimmed: FeedbackState = {
        messages: state.messages.slice(-40),
        notes: state.notes.slice(-50),
        proactiveEnabled: state.proactiveEnabled,
      };
      this.store.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
}
