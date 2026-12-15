import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const VALID_CATEGORIES = ['Controls', 'Camera', 'Visuals', 'Gameplay', 'Feature', 'Other'] as const;
const VALID_SEVERITIES = ['low', 'medium', 'high'] as const;

interface ChatHistoryItem {
  role: 'user' | 'bot';
  text: string;
}

interface GameContextPayload {
  gameState?: string;
  score?: number;
  distance?: number;
  level?: number;
  levelName?: string;
  worldTourCityName?: string;
  selectedSkinId?: string;
  runCoins?: number;
  stumbled?: boolean;
}

interface FeedbackChatRequestBody {
  message?: unknown;
  history?: unknown;
  gameContext?: unknown;
}

interface StructuredFeedbackReply {
  reply: string;
  followUpSuggestions?: string[];
  extractedNote?: {
    hasActionableFeedback: boolean;
    category: (typeof VALID_CATEGORIES)[number];
    severity: (typeof VALID_SEVERITIES)[number];
    summary: string;
    requestedChange: string;
  };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeHistory(raw: unknown): ChatHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: ChatHistoryItem[] = [];
  for (const entry of raw.slice(-10)) {
    if (!entry || typeof entry !== 'object') continue;
    const role = (entry as { role?: unknown }).role;
    const text = (entry as { text?: unknown }).text;
    if ((role === 'user' || role === 'bot') && typeof text === 'string' && text.trim().length > 0) {
      cleaned.push({ role, text: text.trim().slice(0, 600) });
    }
  }
  return cleaned;
}

function sanitizeContext(raw: unknown): GameContextPayload {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  return {
    gameState: typeof obj.gameState === 'string' ? obj.gameState.slice(0, 32) : undefined,
    score: typeof obj.score === 'number' && Number.isFinite(obj.score) ? Math.round(obj.score) : undefined,
    distance:
      typeof obj.distance === 'number' && Number.isFinite(obj.distance) ? Math.round(obj.distance) : undefined,
    level: typeof obj.level === 'number' && Number.isFinite(obj.level) ? Math.round(obj.level) : undefined,
    levelName: typeof obj.levelName === 'string' ? obj.levelName.slice(0, 60) : undefined,
    worldTourCityName:
      typeof obj.worldTourCityName === 'string' ? obj.worldTourCityName.slice(0, 60) : undefined,
    selectedSkinId: typeof obj.selectedSkinId === 'string' ? obj.selectedSkinId.slice(0, 40) : undefined,
    runCoins:
      typeof obj.runCoins === 'number' && Number.isFinite(obj.runCoins) ? Math.round(obj.runCoins) : undefined,
    stumbled: typeof obj.stumbled === 'boolean' ? obj.stumbled : undefined,
  };
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const feedbackRateBuckets = new Map<string, number[]>();

function checkFeedbackRateLimit(clientKey: string, now = Date.now()): boolean {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const timestamps = (feedbackRateBuckets.get(clientKey) ?? []).filter((t) => t > cutoff);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    feedbackRateBuckets.set(clientKey, timestamps);
    return false;
  }
  timestamps.push(now);
  feedbackRateBuckets.set(clientKey, timestamps);
  if (feedbackRateBuckets.size > 2000) {
    for (const [key, list] of feedbackRateBuckets.entries()) {
      if (list.every((t) => t <= cutoff)) {
        feedbackRateBuckets.delete(key);
      }
    }
  }
  return true;
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (iframe-safe for embedded web portals & preview hosts)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/feedback-chat', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkFeedbackRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Too many feedback messages in a minute. Please pause briefly and try again.',
      });
      return;
    }

    try {
      const body = (req.body ?? {}) as FeedbackChatRequestBody;
      const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
      if (!rawMessage) {
        res.status(400).json({ error: 'Please enter a feedback message.' });
        return;
      }
      if (rawMessage.length > 1000) {
        res.status(400).json({ error: 'Message is too long (max 1000 characters).' });
        return;
      }

      const history = sanitizeHistory(body.history);
      const gameContext = sanitizeContext(body.gameContext);

      const ai = getGeminiClient();

      const contextLines = [
        `Current Game: Street Dash (3-lane Subway Surfers style endless runner)`,
        gameContext.gameState ? `State: ${gameContext.gameState}` : null,
        gameContext.worldTourCityName ? `City Theme: ${gameContext.worldTourCityName}` : null,
        typeof gameContext.distance === 'number' ? `Distance: ${gameContext.distance}m` : null,
        typeof gameContext.score === 'number' ? `Score: ${gameContext.score}` : null,
        gameContext.levelName ? `Level: ${gameContext.level ?? 1} (${gameContext.levelName})` : null,
        gameContext.selectedSkinId ? `Hero Skin: ${gameContext.selectedSkinId}` : null,
        gameContext.stumbled ? `Player recently stumbled/bumped an obstacle` : null,
      ]
        .filter(Boolean)
        .join('\n');

      const transcript = history
        .map((m) => `${m.role === 'user' ? 'Player' : 'Feedback Coach'}: ${m.text}`)
        .join('\n');

      const prompt = [
        `[LIVE GAMEPLAY CONTEXT]\n${contextLines}`,
        transcript ? `[RECENT CHAT]\n${transcript}` : '',
        `[LATEST PLAYER MESSAGE]\n${rawMessage}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are the friendly in-game Feedback Assistant for "Street Dash", a 3-lane endless runner game. ' +
            'Your job is to talk to the player while they play, ask what feels off or frustrating, and note down exact changes they want. ' +
            'Match the player\'s language naturally: if they write in Hindi or Hinglish, reply in natural conversational Hinglish; if they write in English, reply in friendly concise English. ' +
            'Keep `reply` concise (2-3 short sentences max): empathize with their point, confirm you logged the requested change, and ask at most one short helpful follow-up question. ' +
            'Provide 2-3 short clickable `followUpSuggestions` (under 6 words each) in the same language. ' +
            'Set `extractedNote.hasActionableFeedback` to true whenever the player describes a bug, annoyance, visual issue, control issue, or requested feature/change, and summarize it cleanly.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: {
                type: Type.STRING,
                description: 'Friendly concise 2-3 sentence reply matching the player language.',
              },
              followUpSuggestions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2-3 short follow-up quick replies under 6 words each.',
              },
              extractedNote: {
                type: Type.OBJECT,
                properties: {
                  hasActionableFeedback: {
                    type: Type.BOOLEAN,
                    description: 'True if the player reported an issue or requested a change.',
                  },
                  category: {
                    type: Type.STRING,
                    enum: [...VALID_CATEGORIES],
                  },
                  severity: {
                    type: Type.STRING,
                    enum: [...VALID_SEVERITIES],
                  },
                  summary: {
                    type: Type.STRING,
                    description: 'Short 1-line summary of what felt wrong or what was requested.',
                  },
                  requestedChange: {
                    type: Type.STRING,
                    description: 'Concrete suggested change to implement in the game.',
                  },
                },
                required: ['hasActionableFeedback', 'category', 'severity', 'summary', 'requestedChange'],
              },
            },
            required: ['reply', 'followUpSuggestions', 'extractedNote'],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Empty response from feedback assistant. Please try again.' });
        return;
      }

      const parsed = JSON.parse(rawText) as StructuredFeedbackReply;
      const safeSuggestions = Array.isArray(parsed.followUpSuggestions)
        ? parsed.followUpSuggestions
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .slice(0, 3)
        : [];

      res.json({
        reply: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : rawText,
        followUpSuggestions: safeSuggestions,
        extractedNote: parsed.extractedNote?.hasActionableFeedback
          ? {
              category: VALID_CATEGORIES.includes(parsed.extractedNote.category)
                ? parsed.extractedNote.category
                : 'Other',
              severity: VALID_SEVERITIES.includes(parsed.extractedNote.severity)
                ? parsed.extractedNote.severity
                : 'medium',
              summary: String(parsed.extractedNote.summary || rawMessage).slice(0, 180),
              requestedChange: String(parsed.extractedNote.requestedChange || rawMessage).slice(0, 260),
            }
          : null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'GEMINI_API_KEY_MISSING') {
        res.status(503).json({
          error:
            'Gemini API key is not configured yet. Please check Settings > Secrets to enable AI feedback replies.',
        });
        return;
      }
      if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
        res.status(502).json({
          error:
            'Feedback assistant could not authenticate with Gemini. Please check your API key in Settings > Secrets.',
        });
        return;
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'Feedback assistant is temporarily busy (rate limit reached). Please wait a moment and try again.',
        });
        return;
      }
      res.status(500).json({
        error: 'Could not reach the feedback assistant right now. Please try again.',
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Street Dash server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start Street Dash server:', err);
  process.exit(1);
});
