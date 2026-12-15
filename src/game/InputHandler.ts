import { GameConfig } from './GameConfig';
import type { SwipeAction } from './types';

export interface InputCallbacks {
  onSwipe: (action: SwipeAction) => void;
  onHoverboardTrigger?: () => void;
  onPauseToggle: () => void;
  onStartFromKey: () => void;
  onAutoPauseBackground: () => void;
  isPlaying: () => boolean;
  isTitleOrGameOver: () => boolean;
}

/**
 * Handles both touch/pointer swipes (triggering immediately after 40px movement,
 * one action per swipe) and keyboard arrow/WASD/Space/P/Escape inputs.
 */
export class InputHandler {
  private element: HTMLElement | null = null;
  private callbacks: InputCallbacks;

  private pointerActive = false;
  private pointerId = -1;
  private startX = 0;
  private startY = 0;
  private swipeConsumed = false;
  private lastTapTime = 0;
  private lastTapX = 0;
  private lastTapY = 0;
  private lastSpaceTime = 0;
  private readonly heldKeys = new Set<string>();

  constructor(callbacks: InputCallbacks) {
    this.callbacks = callbacks;
  }

  public attach(element: HTMLElement): () => void {
    this.element = element;

    element.addEventListener('pointerdown', this.handlePointerDown, { passive: false });
    window.addEventListener('pointermove', this.handlePointerMove, { passive: false });
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    return () => {
      element.removeEventListener('pointerdown', this.handlePointerDown);
      window.removeEventListener('pointermove', this.handlePointerMove);
      window.removeEventListener('pointerup', this.handlePointerUp);
      window.removeEventListener('pointercancel', this.handlePointerUp);
      window.removeEventListener('keydown', this.handleKeyDown);
      window.removeEventListener('keyup', this.handleKeyUp);
      window.removeEventListener('blur', this.handleBlur);
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.element = null;
    };
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (!this.callbacks.isPlaying()) return;
    // Ignore clicks on HUD buttons, form controls, or the Feedback Chatbot UI
    if ((e.target as HTMLElement | null)?.closest('button, input, textarea, select, [data-feedback-ui]')) {
      return;
    }
    if (this.pointerActive) return;

    this.pointerActive = true;
    this.pointerId = e.pointerId;
    this.startX = e.clientX;
    this.startY = e.clientY;
    this.swipeConsumed = false;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.pointerActive || e.pointerId !== this.pointerId || this.swipeConsumed) return;
    if (!this.callbacks.isPlaying()) return;

    const dx = e.clientX - this.startX;
    const dy = e.clientY - this.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (Math.max(absX, absY) >= GameConfig.SWIPE_THRESHOLD_PX) {
      this.swipeConsumed = true;
      if (absX >= absY) {
        this.callbacks.onSwipe(dx < 0 ? 'left' : 'right');
      } else {
        this.callbacks.onSwipe(dy < 0 ? 'up' : 'down');
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.pointerId === this.pointerId) {
      const wasTap =
        !this.swipeConsumed &&
        Math.hypot(e.clientX - this.startX, e.clientY - this.startY) < 22;
      this.pointerActive = false;
      this.pointerId = -1;
      this.swipeConsumed = false;

      if (wasTap && this.callbacks.isPlaying()) {
        const now = performance.now();
        if (
          now - this.lastTapTime <= 340 &&
          Math.hypot(e.clientX - this.lastTapX, e.clientY - this.lastTapY) < 90
        ) {
          this.lastTapTime = 0;
          this.callbacks.onHoverboardTrigger?.();
        } else {
          this.lastTapTime = now;
          this.lastTapX = e.clientX;
          this.lastTapY = e.clientY;
        }
      }
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    const isTypingInInput =
      target !== null &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);

    if (isTypingInInput) {
      if (e.code === 'Escape') {
        this.callbacks.onPauseToggle();
      }
      return;
    }

    const code = e.code;
    // Prevent scrolling on arrow keys / space
    if (
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    // Edge-triggered only (never repeat on key hold)
    if (e.repeat || this.heldKeys.has(code)) return;
    this.heldKeys.add(code);

    if (code === 'Escape' || code === 'KeyP') {
      this.callbacks.onPauseToggle();
      return;
    }

    if ((code === 'Enter' || code === 'Space') && this.callbacks.isTitleOrGameOver()) {
      this.callbacks.onStartFromKey();
      return;
    }

    if (!this.callbacks.isPlaying()) return;

    switch (code) {
      case 'ArrowLeft':
      case 'KeyA':
        this.callbacks.onSwipe('left');
        break;
      case 'ArrowRight':
      case 'KeyD':
        this.callbacks.onSwipe('right');
        break;
      case 'ArrowUp':
      case 'KeyW':
        this.callbacks.onSwipe('up');
        break;
      case 'Space': {
        const now = performance.now();
        if (now - this.lastSpaceTime <= 320) {
          this.lastSpaceTime = 0;
          this.callbacks.onHoverboardTrigger?.();
        } else {
          this.lastSpaceTime = now;
          this.callbacks.onSwipe('up');
        }
        break;
      }
      case 'KeyH':
      case 'KeyB':
        this.callbacks.onHoverboardTrigger?.();
        break;
      case 'ArrowDown':
      case 'KeyS':
        this.callbacks.onSwipe('down');
        break;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private handleBlur = (): void => {
    // Release held keys & active swipe cleanly without auto-pausing on window blur
    this.heldKeys.clear();
    this.pointerActive = false;
    this.swipeConsumed = false;
  };

  private handleVisibilityChange = (): void => {
    this.heldKeys.clear();
    this.pointerActive = false;
    if (document.visibilityState === 'hidden') {
      this.callbacks.onAutoPauseBackground();
    }
  };
}
