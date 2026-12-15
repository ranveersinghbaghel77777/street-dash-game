import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  ClipboardList,
  Copy,
  MessageSquare,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { submitFeedbackToOwner } from '../game/CloudSync';
import {
  evaluateProactiveCheckIn,
  FeedbackStorage,
  formatFeedbackNotesForExport,
  type FeedbackCategory,
  type FeedbackChatMessage,
  type FeedbackSeverity,
  type FeedbackState,
  type ProactiveCheckIn,
  type SavedFeedbackNote,
} from '../game/FeedbackManager';
import type { HudSnapshot } from '../game/types';

interface FeedbackChatbotProps {
  hud: HudSnapshot;
  selectedSkinId: string;
  currentUser: User | null;
  isOpen: boolean;
  pausedByChat: boolean;
  lastRunId: string | null;
  onOpen: () => void;
  onClose: () => void;
}

interface ApiFeedbackResponse {
  reply?: string;
  followUpSuggestions?: string[];
  extractedNote?: {
    category: FeedbackCategory;
    severity: FeedbackSeverity;
    summary: string;
    requestedChange: string;
  } | null;
  error?: string;
}

type DrawerTab = 'chat' | 'notes';

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function FeedbackChatbot({
  hud,
  selectedSkinId,
  currentUser,
  isOpen,
  pausedByChat,
  lastRunId,
  onOpen,
  onClose,
}: FeedbackChatbotProps) {
  const storageRef = useRef<FeedbackStorage | null>(null);
  if (!storageRef.current) {
    storageRef.current = new FeedbackStorage();
  }

  const [state, setState] = useState<FeedbackState>(() => storageRef.current!.load());
  const [activeTab, setActiveTab] = useState<DrawerTab>('chat');
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedText, setLastFailedText] = useState<string | null>(null);
  const [copiedNotes, setCopiedNotes] = useState(false);
  const [activeBubble, setActiveBubble] = useState<ProactiveCheckIn | null>(null);

  // Gameplay telemetry refs for proactive check-in scheduler
  const activePlaySecRef = useRef(0);
  const stumbleCountRef = useRef(0);
  const prevGuardActiveRef = useRef(false);
  const lastPromptAtSecRef = useRef(-1);
  const lastStumblePromptedRef = useRef(0);
  const lastLevelPromptedRef = useRef(1);
  const lastPromptIdRef = useRef<string | null>(null);
  const lastGameoverRunIdRef = useRef<string | null>(null);
  const bubbleAutoDismissRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const hudRef = useRef(hud);
  hudRef.current = hud;
  const stateRef = useRef(state);
  stateRef.current = state;

  const updateState = useCallback((updater: (prev: FeedbackState) => FeedbackState) => {
    setState((prev) => {
      const next = updater(prev);
      stateRef.current = next;
      storageRef.current?.save(next);
      return next;
    });
  }, []);

  // Track stumbles cleanly when guard surges in during active play
  useEffect(() => {
    if (hud.gameState === 'playing' && hud.playPhase === 'running') {
      if (hud.guardActive && !prevGuardActiveRef.current && hud.distance > 12) {
        stumbleCountRef.current += 1;
      }
      prevGuardActiveRef.current = hud.guardActive;
    } else if (hud.gameState === 'title') {
      prevGuardActiveRef.current = false;
      activePlaySecRef.current = 0;
      stumbleCountRef.current = 0;
      lastPromptAtSecRef.current = -1;
      lastStumblePromptedRef.current = 0;
      lastLevelPromptedRef.current = 1;
    }
  }, [hud.gameState, hud.playPhase, hud.guardActive, hud.distance]);

  // Clear bubble when drawer opens
  useEffect(() => {
    if (isOpen) {
      setActiveBubble(null);
      if (bubbleAutoDismissRef.current !== null) {
        window.clearTimeout(bubbleAutoDismissRef.current);
        bubbleAutoDismissRef.current = null;
      }
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
    }
  }, [isOpen]);

  // Auto-scroll chat feed when messages update or drawer opens
  useEffect(() => {
    if (isOpen && activeTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [isOpen, activeTab, state.messages.length, isSending]);

  const showProactiveBubble = useCallback(
    (checkIn: ProactiveCheckIn) => {
      lastPromptAtSecRef.current = activePlaySecRef.current;
      lastPromptIdRef.current = checkIn.id;
      if (checkIn.reason === 'stumble') {
        lastStumblePromptedRef.current = stumbleCountRef.current;
      } else if (checkIn.reason === 'level_up') {
        lastLevelPromptedRef.current = hudRef.current.level;
      } else if (checkIn.reason === 'gameover') {
        lastGameoverRunIdRef.current = lastRunId;
      }

      setActiveBubble(checkIn);

      // Append the proactive prompt to chat history so opening the drawer preserves the question
      updateState((prev) => {
        const lastMsg = prev.messages[prev.messages.length - 1];
        if (lastMsg && lastMsg.role === 'bot' && lastMsg.text === checkIn.promptText) {
          return prev;
        }
        return {
          ...prev,
          messages: [
            ...prev.messages,
            {
              id: createId('bot-ping'),
              role: 'bot',
              text: checkIn.promptText,
              timestamp: Date.now(),
              suggestions: checkIn.quickReplies,
            },
          ],
        };
      });

      if (bubbleAutoDismissRef.current !== null) {
        window.clearTimeout(bubbleAutoDismissRef.current);
      }
      // Auto-dismiss mid-run ping after 11s if player keeps sprinting
      if (checkIn.reason !== 'gameover') {
        bubbleAutoDismissRef.current = window.setTimeout(() => {
          setActiveBubble(null);
          bubbleAutoDismissRef.current = null;
        }, 11000);
      }
    },
    [lastRunId, updateState]
  );

  // 1Hz proactive gameplay check-in evaluator
  useEffect(() => {
    const timer = window.setInterval(() => {
      const h = hudRef.current;
      if (h.gameState === 'playing' && h.playPhase === 'running') {
        activePlaySecRef.current += 1;
      }

      const checkIn = evaluateProactiveCheckIn({
        gameState: h.gameState,
        playPhase: h.playPhase,
        activePlaySeconds: activePlaySecRef.current,
        distance: h.distance,
        level: h.level,
        stumbleCount: stumbleCountRef.current,
        proactiveEnabled: stateRef.current.proactiveEnabled,
        isChatOpen: isOpen,
        hasActiveBubble: activeBubble !== null,
        lastPromptAtPlaySec: lastPromptAtSecRef.current,
        lastStumblePrompted: lastStumblePromptedRef.current,
        lastLevelPrompted: lastLevelPromptedRef.current,
        lastPromptId: lastPromptIdRef.current,
        gameoverRunId: lastRunId,
        lastGameoverPromptedRunId: lastGameoverRunIdRef.current,
      });

      if (checkIn) {
        showProactiveBubble(checkIn);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isOpen, activeBubble, lastRunId, showProactiveBubble]);

  useEffect(() => {
    return () => {
      if (bubbleAutoDismissRef.current !== null) {
        window.clearTimeout(bubbleAutoDismissRef.current);
      }
    };
  }, []);

  const sendFeedbackMessage = useCallback(
    async (rawText: string, isRetry = false) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSending) return;

      setErrorMessage(null);
      setLastFailedText(null);
      setActiveTab('chat');

      const priorHistory = stateRef.current.messages.slice(-8).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      if (!isRetry) {
        const userMsg: FeedbackChatMessage = {
          id: createId('user'),
          role: 'user',
          text: trimmed,
          timestamp: Date.now(),
        };
        updateState((prev) => ({
          ...prev,
          messages: [...prev.messages, userMsg],
        }));
        setInputText('');
      }

      setIsSending(true);
      try {
        const h = hudRef.current;
        const contextLabel = `${h.worldTourCityName} · ${Math.round(h.distance)}m · LV ${h.level}`;
        let data: ApiFeedbackResponse = {};
        let usedDirectFallback = false;

        try {
          const response = await fetch('/api/feedback-chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: trimmed,
              history: priorHistory,
              gameContext: {
                gameState: h.gameState,
                score: h.score,
                distance: Math.round(h.distance),
                level: h.level,
                levelName: h.levelName,
                worldTourCityName: h.worldTourCityName,
                selectedSkinId,
                runCoins: h.runCoins,
                stumbled: h.guardActive,
              },
            }),
          });
          if (response.ok) {
            data = (await response.json().catch(() => ({}))) as ApiFeedbackResponse;
          } else {
            usedDirectFallback = true;
          }
        } catch {
          usedDirectFallback = true;
        }

        if (usedDirectFallback || !data.reply) {
          const fallbackNote: SavedFeedbackNote = {
            id: createId('note'),
            createdAt: Date.now(),
            category: 'Gameplay',
            severity: 'medium',
            summary: trimmed.slice(0, 180),
            requestedChange: trimmed.slice(0, 260),
            rawUserMessage: trimmed,
            contextLabel,
          };

          if (currentUser && currentUser.email) {
            await submitFeedbackToOwner(currentUser, {
              category: fallbackNote.category,
              severity: fallbackNote.severity,
              summary: fallbackNote.summary,
              requestedChange: fallbackNote.requestedChange,
              rawMessage: trimmed,
              contextLabel,
            });
          }

          const botMsg: FeedbackChatMessage = {
            id: createId('bot'),
            role: 'bot',
            text: 'Thanks! Aapka feedback directly Game Owner ke inbox me save ho gaya hai. Aur kuch improve karna ho toh batao!',
            timestamp: Date.now(),
            suggestions: ['Controls feel fast', 'More skins please', 'Everything is great!'],
            linkedNoteId: fallbackNote.id,
          };

          updateState((prev) => ({
            ...prev,
            messages: [...prev.messages, botMsg],
            notes: [fallbackNote, ...prev.notes],
          }));
          return;
        }

        let createdNote: SavedFeedbackNote | null = null;
        if (data.extractedNote) {
          createdNote = {
            id: createId('note'),
            createdAt: Date.now(),
            category: data.extractedNote.category,
            severity: data.extractedNote.severity,
            summary: data.extractedNote.summary,
            requestedChange: data.extractedNote.requestedChange,
            rawUserMessage: trimmed,
            contextLabel,
          };
        }

        // Route every signed-in player feedback directly to the Game Owner's Firestore Inbox
        if (currentUser && currentUser.email) {
          const payload = createdNote
            ? {
                category: createdNote.category,
                severity: createdNote.severity,
                summary: createdNote.summary,
                requestedChange: createdNote.requestedChange,
                rawMessage: trimmed,
                contextLabel,
              }
            : {
                category: 'Other',
                severity: 'low',
                summary: trimmed.slice(0, 180),
                requestedChange: trimmed.slice(0, 260),
                rawMessage: trimmed,
                contextLabel,
              };
          submitFeedbackToOwner(currentUser, payload).catch((err) => {
            console.error('Could not forward feedback to owner inbox:', err);
          });
        }

        const botMsg: FeedbackChatMessage = {
          id: createId('bot'),
          role: 'bot',
          text: data.reply,
          timestamp: Date.now(),
          suggestions: data.followUpSuggestions,
          linkedNoteId: createdNote?.id,
        };

        updateState((prev) => ({
          ...prev,
          messages: [...prev.messages, botMsg],
          notes: createdNote ? [createdNote, ...prev.notes] : prev.notes,
        }));
      } catch {
        setErrorMessage('Could not save feedback right now. Please check your connection and retry.');
        setLastFailedText(trimmed);
      } finally {
        setIsSending(false);
      }
    },
    [currentUser, isSending, selectedSkinId, updateState]
  );

  const handleQuickReplyFromBubble = (replyText: string) => {
    setActiveBubble(null);
    onOpen();
    void sendFeedbackMessage(replyText);
  };

  const handleCopyAllNotes = async () => {
    const text = formatFeedbackNotesForExport(state.notes);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedNotes(true);
      window.setTimeout(() => setCopiedNotes(false), 2000);
    } catch {
      setCopiedNotes(false);
    }
  };

  const handleDeleteNote = (noteId: string) => {
    updateState((prev) => ({
      ...prev,
      notes: prev.notes.filter((n) => n.id !== noteId),
    }));
  };

  const handleClearNotes = () => {
    updateState((prev) => ({
      ...prev,
      notes: [],
    }));
  };

  const handleToggleProactive = () => {
    updateState((prev) => ({
      ...prev,
      proactiveEnabled: !prev.proactiveEnabled,
    }));
    if (state.proactiveEnabled) {
      setActiveBubble(null);
    }
  };

  return (
    <div
      data-feedback-ui="true"
      className="pointer-events-none fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40 flex flex-col items-end gap-2.5"
    >
      {/* Proactive Mid-Run / Post-Run Check-In Bubble */}
      {!isOpen && activeBubble && (
        <div
          data-testid="feedback-proactive-bubble"
          role="status"
          aria-live="polite"
          className="pointer-events-auto animate-pop-in w-[min(310px,calc(100vw-2rem))] rounded-2xl border-2 border-[#0F172A] bg-[#0F172A]/95 p-3.5 text-slate-100 shadow-[0_6px_0_#090D1A]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-extrabold tracking-wide text-[#FACC15]">
              Feedback Check-In
            </div>
            <button
              type="button"
              aria-label="Dismiss feedback check-in"
              onClick={() => setActiveBubble(null)}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <p className="mt-1 text-sm font-medium leading-snug text-slate-100">
            {activeBubble.promptText}
          </p>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {activeBubble.quickReplies.slice(0, 2).map((qr) => (
              <button
                key={qr}
                type="button"
                onClick={() => handleQuickReplyFromBubble(qr)}
                className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:border-[#FACC15] hover:text-[#FACC15] whitespace-nowrap"
              >
                {qr}
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-800 pt-2">
            <span className="text-[11px] text-slate-400">
              {hud.gameState === 'playing' ? 'Auto-pauses run on reply' : 'Share what to change'}
            </span>
            <button
              type="button"
              data-testid="feedback-bubble-reply-btn"
              onClick={() => {
                setActiveBubble(null);
                onOpen();
              }}
              className="cursor-pointer rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-extrabold text-[#090D1A] transition-transform hover:bg-[#FDE047] active:translate-y-0.5 whitespace-nowrap shrink-0"
            >
              Reply
            </button>
          </div>
        </div>
      )}

      {/* Expanded Feedback Chatbot Drawer */}
      {isOpen && (
        <section
          data-testid="feedback-chat-drawer"
          aria-label="Game feedback chatbot"
          className="pointer-events-auto flex w-[min(392px,calc(100vw-2rem))] max-h-[min(560px,calc(100vh-5.5rem))] flex-col overflow-hidden rounded-2xl border-2 border-[#0F172A] bg-[#0F172A]/98 text-slate-100 shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
        >
          {/* Drawer Header */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#141E36] px-4 py-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-extrabold tracking-tight text-white truncate">
                Game Feedback
              </h2>
              <p className="text-xs text-slate-400 truncate">
                {pausedByChat
                  ? 'Run paused while chatting · Close to resume'
                  : 'Batao kya theek nahi laga ya kya change chahiye'}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label={
                  state.proactiveEnabled
                    ? 'Mute in-game feedback check-ins'
                    : 'Enable in-game feedback check-ins'
                }
                title={
                  state.proactiveEnabled
                    ? 'In-game check-ins ON (click to mute)'
                    : 'In-game check-ins muted (click to enable)'
                }
                onClick={handleToggleProactive}
                className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border transition-colors ${
                  state.proactiveEnabled
                    ? 'border-slate-700 bg-slate-800/80 text-[#FACC15] hover:bg-slate-700'
                    : 'border-slate-800 bg-slate-900 text-slate-500 hover:text-slate-300'
                }`}
              >
                {state.proactiveEnabled ? (
                  <Bell className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <BellOff className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                data-testid="feedback-close-btn"
                aria-label="Close feedback chat"
                onClick={onClose}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-slate-200 transition-colors hover:bg-slate-700 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Segmented View Tabs: Chat | Saved Notes */}
          <div className="flex items-center gap-1 border-b border-slate-800 bg-[#0D1526] px-4 py-2">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`flex-1 cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === 'chat'
                  ? 'bg-[#1E293B] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              data-testid="feedback-notes-tab"
              onClick={() => setActiveTab('notes')}
              className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === 'notes'
                  ? 'bg-[#1E293B] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="tabular-nums">Saved Notes ({state.notes.length})</span>
            </button>
          </div>

          {activeTab === 'chat' ? (
            <>
              {/* Chat Transcript */}
              <div
                data-testid="feedback-messages"
                className="flex-1 space-y-3 overflow-y-auto px-4 py-3"
              >
                {state.messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const linkedNote = msg.linkedNoteId
                    ? state.notes.find((n) => n.id === msg.linkedNoteId)
                    : null;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                          isUser
                            ? 'bg-[#FACC15] font-semibold text-[#090D1A]'
                            : 'border border-slate-800 bg-[#162038] text-slate-100'
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                        {linkedNote && (
                          <div className="mt-2 border-t border-slate-700/70 pt-1.5 text-[11px] font-medium text-emerald-300">
                            {currentUser ? 'Sent to Game Owner · ' : ''}Saved to Notes · {linkedNote.category}
                          </div>
                        )}
                      </div>

                      {!isUser && msg.suggestions && msg.suggestions.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {msg.suggestions.map((sug) => (
                            <button
                              key={`${msg.id}-${sug}`}
                              type="button"
                              disabled={isSending}
                              onClick={() => void sendFeedbackMessage(sug)}
                              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-[#FACC15] hover:text-[#FACC15] disabled:opacity-50"
                            >
                              {sug}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}

                {isSending && (
                  <div className="flex items-start">
                    <div className="rounded-2xl border border-slate-800 bg-[#162038] px-3.5 py-2 text-xs font-medium text-slate-300">
                      Soch raha hoon...
                    </div>
                  </div>
                )}

                {errorMessage && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200"
                  >
                    <p>{errorMessage}</p>
                    {lastFailedText && (
                      <button
                        type="button"
                        onClick={() => void sendFeedbackMessage(lastFailedText, true)}
                        className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-500/20 px-2.5 py-1 text-xs font-bold text-rose-100 hover:bg-rose-500/30"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                    )}
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Message Input Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendFeedbackMessage(inputText);
                }}
                className="flex items-center gap-2 border-t border-slate-800 bg-[#141E36] p-3"
              >
                <input
                  ref={inputRef}
                  type="text"
                  data-testid="feedback-input"
                  aria-label="Write your game feedback"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Kya change chahiye? Yahan likho..."
                  maxLength={1000}
                  disabled={isSending}
                  className="h-11 flex-1 rounded-xl border border-slate-700 bg-[#0B1222] px-3.5 text-sm text-white placeholder-slate-400 outline-none focus:border-[#FACC15] disabled:opacity-60"
                />
                <button
                  type="submit"
                  data-testid="feedback-send-btn"
                  aria-label="Send feedback message"
                  disabled={isSending || !inputText.trim()}
                  className="flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] px-4 text-sm font-extrabold text-[#090D1A] transition-colors hover:bg-[#FDE047] disabled:cursor-not-allowed disabled:opacity-45 shrink-0"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Send</span>
                </button>
              </form>
            </>
          ) : (
            /* Saved Change Requests Tab */
            <div className="flex flex-1 flex-col overflow-hidden">
              <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
                {state.notes.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-400">
                    <p className="font-semibold text-slate-300">No feedback notes saved yet</p>
                    <p className="mt-1 text-xs">
                      Chat tab mein jo bhi issue ya change bataoge, woh automatically yahan save ho jayega.
                    </p>
                  </div>
                ) : (
                  state.notes.map((note) => (
                    <div
                      key={note.id}
                      data-testid="feedback-saved-note"
                      className="rounded-xl border border-slate-800 bg-[#141E36] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[11px] font-semibold text-slate-400">
                          <span className="text-[#FACC15]">{note.category}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="capitalize">{note.severity}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{note.contextLabel}</span>
                        </div>
                        <button
                          type="button"
                          aria-label={`Delete feedback note: ${note.summary}`}
                          onClick={() => handleDeleteNote(note.id)}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-rose-400 shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <p className="mt-1 text-sm font-bold text-white">{note.summary}</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-300">
                        {note.requestedChange}
                      </p>
                    </div>
                  ))
                )}
              </div>

              {state.notes.length > 0 && (
                <div className="flex items-center justify-between gap-2 border-t border-slate-800 bg-[#141E36] px-4 py-2.5">
                  <button
                    type="button"
                    onClick={handleClearNotes}
                    className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                  >
                    Clear All
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyAllNotes()}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#FACC15] px-3 py-1.5 text-xs font-extrabold text-[#090D1A] hover:bg-[#FDE047]"
                  >
                    {copiedNotes ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy All Notes</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Compact Bottom-Right Feedback Launcher Button */}
      {!isOpen && (
        <button
          type="button"
          tabIndex={-1}
          data-testid="feedback-launcher-btn"
          aria-label="Open game feedback chat"
          onClick={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            onOpen();
          }}
          className="pointer-events-auto flex h-11 cursor-pointer items-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#161D33]/92 px-3.5 text-white shadow-[0_4px_0_#090D1A] transition-transform duration-150 hover:bg-[#1E2B4D] active:translate-y-0.5 whitespace-nowrap shrink-0"
        >
          <MessageSquare className="h-4.5 w-4.5 text-[#FACC15] shrink-0" aria-hidden="true" />
          <span className="font-display text-xs font-extrabold tracking-wide">Feedback</span>
          {state.notes.length > 0 && (
            <span className="font-mono text-[11px] font-bold text-slate-300 tabular-nums">
              · {state.notes.length}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
