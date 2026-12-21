import { hbb } from '../protocol';
import type { PasteShortcutMode } from './input-mode';
import { mapKeycode } from './keycodes';
import { keyIdentity } from './keys';
import { isLocalPasteShortcut, localPlatform } from './local-paste';

export interface RemoteDisplay {
  x: number;
  y: number;
  width: number;
  height: number;
}
type Input = { keyEvent?: hbb.IKeyEvent; mouseEvent?: hbb.IMouseEvent };

/** legacy keeps the historical behaviour; remote sends physical Map-mode keys. */
export type RemoteInputMode = 'legacy' | 'local' | 'remote';

export interface RemoteInputOptions {
  inputMode?: RemoteInputMode;
  peerPlatform?: string;
  onText?: (text: string) => void;
  pasteShortcutMode?: PasteShortcutMode;
}

export function modifiers(
  event: {
    altKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    metaKey: boolean;
  },
  ownCode = '',
): hbb.ControlKey[] {
  const result: hbb.ControlKey[] = [];
  if (event.altKey && !ownCode.startsWith('Alt'))
    result.push(hbb.ControlKey.Alt);
  if (event.ctrlKey && !ownCode.startsWith('Control'))
    result.push(hbb.ControlKey.Control);
  if (event.shiftKey && !ownCode.startsWith('Shift'))
    result.push(hbb.ControlKey.Shift);
  if (event.metaKey && !ownCode.startsWith('Meta'))
    result.push(hbb.ControlKey.Meta);
  return result;
}

export function remotePoint(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  display: RemoteDisplay,
) {
  if (rect.width <= 0 || rect.height <= 0) return undefined;
  const x = Math.floor(((clientX - rect.left) * display.width) / rect.width);
  const y = Math.floor(((clientY - rect.top) * display.height) / rect.height);
  return {
    x: display.x + Math.max(0, Math.min(display.width - 1, x)),
    y: display.y + Math.max(0, Math.min(display.height - 1, y)),
  };
}

export interface StickyModifiersSource {
  get: () => readonly hbb.ControlKey[];
  clear: () => void;
}

function isModifierCode(code: string) {
  return /^(Control|Alt|Shift|Meta)(Left|Right)$/.test(code);
}

function isShiftCode(code: string) {
  return code === 'ShiftLeft' || code === 'ShiftRight';
}

function isLocalTextKey(event: KeyboardEvent) {
  const altGraph =
    typeof event.getModifierState === 'function' &&
    event.getModifierState('AltGraph');
  if (altGraph) return event.key.length === 1;
  if (event.ctrlKey || event.altKey || event.metaKey) return false;
  if (event.key === 'Dead' || event.key === 'Process') return true;
  return event.key.length === 1;
}

function chunkText(text: string, maxBytes = 4096): string[] {
  const encoder = new TextEncoder();
  const chunks: string[] = [];
  let chunk = '';
  let bytes = 0;
  for (const char of text) {
    const size = encoder.encode(char).byteLength;
    if (bytes + size > maxBytes && chunk) {
      chunks.push(chunk);
      chunk = '';
      bytes = 0;
    }
    chunk += char;
    bytes += size;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

function isPhysicalModifierHeld(
  event: {
    altKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    metaKey: boolean;
  },
  mod: hbb.ControlKey,
) {
  if (mod === hbb.ControlKey.Control) return event.ctrlKey;
  if (mod === hbb.ControlKey.Alt) return event.altKey;
  if (mod === hbb.ControlKey.Shift) return event.shiftKey;
  if (mod === hbb.ControlKey.Meta) return event.metaKey;
  return false;
}

export class RemoteInput {
  private keys = new Map<string, hbb.IKeyEvent>();
  private latchedForKeys = new Map<string, hbb.ControlKey[]>();
  private buttons = new Set<number>();
  private abort = new AbortController();
  private inputMode: RemoteInputMode;
  private peerPlatform?: string;
  private pasteShortcutMode: PasteShortcutMode;
  private readonly onText?: (text: string) => void;
  private pendingModifiers = new Map<string, hbb.IKeyEvent>();
  private textInput?: HTMLTextAreaElement;
  private composing = false;
  private compositionJustEnded = false;
  private compositionTimer?: ReturnType<typeof setTimeout>;
  private pointerPosition?: { x: number; y: number };
  private pointerInside = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly display: RemoteDisplay,
    private readonly send: (input: Input) => void,
    private readonly onActivity: () => void = () => {},
    private readonly platform: string = localPlatform(),
    private readonly stickyModifiers?: StickyModifiersSource,
    options: RemoteInputOptions = {},
  ) {
    this.inputMode = options.inputMode ?? 'legacy';
    this.peerPlatform = options.peerPlatform;
    this.pasteShortcutMode = options.pasteShortcutMode ?? 'local';
    this.onText = options.onText;

    const optionsBag = { signal: this.abort.signal };
    canvas.addEventListener('keydown', this.keydown, optionsBag);
    canvas.addEventListener('focus', this.onCanvasFocus, optionsBag);
    canvas.addEventListener('keyup', this.keyup, optionsBag);
    canvas.addEventListener('pointerdown', this.pointerdown, optionsBag);
    canvas.addEventListener('pointerup', this.pointerup, optionsBag);
    canvas.addEventListener('pointermove', this.pointermove, optionsBag);
    canvas.addEventListener('pointerenter', this.enter, optionsBag);
    canvas.addEventListener('pointerleave', this.leave, optionsBag);
    canvas.addEventListener('pointercancel', this.release, optionsBag);
    canvas.addEventListener(
      'lostpointercapture',
      this.releaseButtons,
      optionsBag,
    );
    canvas.addEventListener('blur', this.release, optionsBag);
    canvas.addEventListener(
      'contextmenu',
      (event) => event.preventDefault(),
      optionsBag,
    );
    canvas.addEventListener('wheel', this.wheel, {
      ...optionsBag,
      passive: false,
    });
    window.addEventListener('blur', this.release, optionsBag);
    window.addEventListener('pagehide', this.release, optionsBag);
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.release();
      },
      optionsBag,
    );

    if (this.inputMode === 'local') this.ensureTextInput();
  }

  setInputMode(mode: RemoteInputMode) {
    if (mode === this.inputMode) return;
    this.release();
    const wasTextInputActive = document.activeElement === this.textInput;
    this.inputMode = mode;
    if (mode === 'local') {
      this.ensureTextInput();
      if (wasTextInputActive || this.pointerInside) this.focusInput();
    } else {
      this.removeTextInput();
      if (wasTextInputActive) this.canvas.focus({ preventScroll: true });
    }
  }

  setPeerPlatform(platform?: string) {
    this.peerPlatform = platform;
  }

  setPasteShortcutMode(mode: PasteShortcutMode) {
    this.pasteShortcutMode = mode;
  }

  getInputElement(): HTMLElement | undefined {
    return this.inputMode === 'local' ? this.textInput : this.canvas;
  }

  focusInput(position?: { x: number; y: number }) {
    if (this.inputMode === 'local') {
      const input = this.ensureTextInput();
      this.positionTextInput(position);
      input.focus({ preventScroll: true });
      return;
    }
    this.canvas.focus({ preventScroll: true });
  }

  private ensureTextInput() {
    if (this.textInput) return this.textInput;
    const input = document.createElement('textarea');
    input.dataset.webClientIme = 'true';
    input.setAttribute('aria-label', 'Remote keyboard input');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('spellcheck', 'false');
    input.tabIndex = -1;
    input.style.position = 'fixed';
    input.style.left = '0';
    input.style.top = '0';
    input.style.width = '1px';
    input.style.height = '1px';
    input.style.margin = '0';
    input.style.padding = '0';
    input.style.border = '0';
    input.style.background = 'transparent';
    input.style.color = 'transparent';
    input.style.caretColor = 'transparent';
    input.style.outline = 'none';
    input.style.resize = 'none';
    input.style.overflow = 'hidden';
    input.style.pointerEvents = 'none';
    input.style.zIndex = '2147483647';
    input.addEventListener('compositionstart', this.onCompositionStart);
    input.addEventListener('compositionupdate', this.onCompositionUpdate);
    input.addEventListener('compositionend', this.onCompositionEnd);
    input.addEventListener('input', this.onTextInput);
    input.addEventListener('keydown', this.keydown);
    input.addEventListener('keyup', this.keyup);
    input.addEventListener('blur', this.onTextBlur);
    document.body.appendChild(input);
    this.textInput = input;
    return input;
  }

  private removeTextInput() {
    const input = this.textInput;
    if (!input) return;
    input.removeEventListener('compositionstart', this.onCompositionStart);
    input.removeEventListener('compositionupdate', this.onCompositionUpdate);
    input.removeEventListener('compositionend', this.onCompositionEnd);
    input.removeEventListener('input', this.onTextInput);
    input.removeEventListener('keydown', this.keydown);
    input.removeEventListener('keyup', this.keyup);
    input.removeEventListener('blur', this.onTextBlur);
    input.remove();
    this.textInput = undefined;
    this.cancelComposition();
  }

  private positionTextInput(position?: { x: number; y: number }) {
    if (!this.textInput) return;
    const point = position ?? this.pointerPosition;
    let x = 0;
    let y = 0;
    if (point) {
      x = point.x;
      y = point.y;
    } else {
      const rect = this.canvas.getBoundingClientRect();
      x = rect.left + 8;
      y = rect.top + 8;
    }
    const width = window.innerWidth || 1024;
    const height = window.innerHeight || 768;
    this.textInput.style.left = `${Math.max(0, Math.min(width - 1, x))}px`;
    this.textInput.style.top = `${Math.max(0, Math.min(height - 1, y))}px`;
  }

  private cancelComposition() {
    this.composing = false;
    this.compositionJustEnded = false;
    if (this.compositionTimer) {
      clearTimeout(this.compositionTimer);
      this.compositionTimer = undefined;
    }
    if (this.textInput) this.textInput.value = '';
  }

  private commitText(text: string) {
    if (!text) return;
    this.onActivity();
    for (const chunk of chunkText(text)) {
      if (this.onText) this.onText(chunk);
      else
        this.send({
          keyEvent: {
            seq: chunk,
            press: true,
            mode: hbb.KeyboardMode.Legacy,
          },
        });
    }
  }

  private onCompositionStart = () => {
    this.composing = true;
    this.compositionJustEnded = false;
    if (this.compositionTimer) {
      clearTimeout(this.compositionTimer);
      this.compositionTimer = undefined;
    }
  };

  private onCompositionUpdate = () => {};

  private onCompositionEnd = (event: CompositionEvent) => {
    this.composing = false;
    const text = event.data || this.textInput?.value || '';
    this.commitText(text);
    if (this.textInput) this.textInput.value = '';
    this.compositionJustEnded = true;
    if (this.compositionTimer) clearTimeout(this.compositionTimer);
    this.compositionTimer = setTimeout(() => {
      this.compositionJustEnded = false;
      this.compositionTimer = undefined;
    }, 0);
  };

  private onTextInput = (event: Event) => {
    const inputEvent = event as InputEvent;
    if (this.composing || inputEvent.isComposing) return;
    if (this.compositionJustEnded) {
      this.compositionJustEnded = false;
      if (this.textInput) this.textInput.value = '';
      return;
    }
    const data =
      typeof inputEvent.data === 'string'
        ? inputEvent.data
        : this.textInput?.value || '';
    this.commitText(data);
    if (this.textInput) this.textInput.value = '';
  };

  private onTextBlur = () => {
    this.release();
  };

  private onCanvasFocus = () => {
    if (this.inputMode === 'local' && document.activeElement === this.canvas)
      this.focusInput();
  };

  private keydown = (event: KeyboardEvent) => {
    const existingLatched = this.latchedForKeys.get(event.code);
    const pendingSticky =
      !isModifierCode(event.code) && !existingLatched
        ? (this.stickyModifiers?.get() ?? [])
        : [];
    const activeSticky = existingLatched ?? pendingSticky;
    const hasSticky = activeSticky.length > 0;
    const hasCommandSticky = activeSticky.some(
      (mod) => mod !== hbb.ControlKey.Shift,
    );

    if (this.inputMode === 'local' && event.target === this.textInput) {
      if (event.isComposing || event.keyCode === 229 || this.composing) return;
      if (isShiftCode(event.code)) {
        if (!this.keys.has(event.code)) {
          const modifier = keyIdentity(event.code, event.key);
          if (modifier) this.pendingModifiers.set(event.code, modifier);
        }
        return;
      }
      if (event.key === 'AltGraph') {
        if (!this.keys.has(event.code)) {
          const modifier = keyIdentity(event.code, event.key);
          if (modifier) this.pendingModifiers.set(event.code, modifier);
        }
        return;
      }
      if (event.key === 'CapsLock') return;
      if (!hasSticky && isLocalTextKey(event)) {
        if (event.target !== this.textInput) this.focusInput();
        return;
      }
    }

    const shortcut =
      !event.isComposing &&
      !event.getModifierState('AltGraph') &&
      (event.ctrlKey || event.altKey || event.metaKey || hasCommandSticky) &&
      /^Key[A-Z]$/.test(event.code);
    const mappedKey =
      this.inputMode === 'remote' && !hasSticky
        ? mapKeycode(this.peerPlatform, event.code)
        : undefined;
    if (
      event.isComposing ||
      (mappedKey === undefined &&
        !shortcut &&
        (event.key === 'Dead' || event.key === 'Process'))
    )
      return;
    // 本地粘贴策略让浏览器产生真实 paste 事件；远端策略则把 Ctrl+V 原样发送。
    if (
      !hasSticky &&
      this.pasteShortcutMode === 'local' &&
      isLocalPasteShortcut(event, this.platform)
    ) {
      this.release();
      return;
    }
    const stickyShiftOnly =
      activeSticky.includes(hbb.ControlKey.Shift) &&
      !hasCommandSticky &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.getModifierState('AltGraph');
    const effectiveKey =
      stickyShiftOnly && Array.from(event.key).length === 1
        ? event.getModifierState('CapsLock')
          ? event.key.toLowerCase()
          : event.key.toUpperCase()
        : event.key;
    const key: hbb.IKeyEvent | undefined =
      this.keys.get(event.code) ||
      (mappedKey !== undefined
        ? { chr: mappedKey, mode: hbb.KeyboardMode.Map }
        : keyIdentity(event.code, effectiveKey, shortcut) ||
          keyIdentity(event.code, event.key, shortcut));
    if (!key) return;
    event.preventDefault();
    this.onActivity();

    const promotedModifiers: hbb.ControlKey[] = [];
    for (const [code, modifier] of this.pendingModifiers) {
      const heldMods = modifiers(event, code);
      this.send({
        keyEvent: {
          ...modifier,
          down: true,
          mode: hbb.KeyboardMode.Legacy,
          modifiers: heldMods,
        },
      });
      this.keys.set(code, modifier);
      if (modifier.controlKey != null)
        promotedModifiers.push(modifier.controlKey);
    }
    this.pendingModifiers.clear();

    const syntheticMods: hbb.ControlKey[] = [];
    if (pendingSticky.length > 0) {
      const heldMods = modifiers(event);
      for (const mod of pendingSticky) {
        if (
          !isPhysicalModifierHeld(event, mod) &&
          !syntheticMods.includes(mod)
        ) {
          syntheticMods.push(mod);
          this.send({
            keyEvent: {
              controlKey: mod,
              down: true,
              mode: hbb.KeyboardMode.Legacy,
              modifiers: [...heldMods],
            },
          });
          if (!heldMods.includes(mod)) heldMods.push(mod);
        }
      }
      if (syntheticMods.length > 0) {
        this.latchedForKeys.set(event.code, syntheticMods);
      }
      this.stickyModifiers?.clear();
    }
    const mergedModifiers = modifiers(event, event.code);
    for (const mod of [...promotedModifiers, ...activeSticky]) {
      if (!mergedModifiers.includes(mod)) mergedModifiers.push(mod);
    }
    this.keys.set(event.code, key);
    this.send({
      keyEvent: {
        ...key,
        down: true,
        mode: key.mode ?? hbb.KeyboardMode.Legacy,
        modifiers: mergedModifiers,
      },
    });
  };

  private keyup = (event: KeyboardEvent) => {
    if (this.pendingModifiers.delete(event.code)) return;
    const key = this.keys.get(event.code);
    if (!key) return;
    event.preventDefault();
    this.keys.delete(event.code);
    const syntheticMods = this.latchedForKeys.get(event.code);
    if (syntheticMods) this.latchedForKeys.delete(event.code);
    const mergedModifiers = modifiers(event, event.code);
    if (syntheticMods) {
      for (const mod of syntheticMods) {
        if (!mergedModifiers.includes(mod)) mergedModifiers.push(mod);
      }
    }
    this.send({
      keyEvent: {
        ...key,
        down: false,
        mode: key.mode ?? hbb.KeyboardMode.Legacy,
        modifiers: mergedModifiers,
      },
    });
    if (syntheticMods) {
      const remainingMods = [...mergedModifiers];
      for (let i = syntheticMods.length - 1; i >= 0; --i) {
        const mod = syntheticMods[i];
        if (isPhysicalModifierHeld(event, mod)) continue;
        const idx = remainingMods.indexOf(mod);
        if (idx >= 0) remainingMods.splice(idx, 1);
        this.send({
          keyEvent: {
            controlKey: mod,
            down: false,
            mode: hbb.KeyboardMode.Legacy,
            modifiers: [...remainingMods],
          },
        });
      }
    }
  };

  private pointermove = (event: PointerEvent) => {
    if (typeof event.clientX === 'number' && typeof event.clientY === 'number')
      this.pointerPosition = { x: event.clientX, y: event.clientY };
    if (event.pointerType === 'touch') return;
    const point = remotePoint(
      event.clientX,
      event.clientY,
      this.canvas.getBoundingClientRect(),
      this.display,
    );
    if (point) {
      this.onActivity();
      this.send({
        mouseEvent: { mask: 0, ...point, modifiers: modifiers(event) },
      });
    }
    // Chorded button changes arrive as pointermove, not pointerdown/up.
    if (this.buttons.size) this.syncButtons(event);
  };

  private enter = (event: PointerEvent) => {
    this.pointerInside = true;
    if (
      event &&
      typeof event.clientX === 'number' &&
      typeof event.clientY === 'number'
    )
      this.pointerPosition = { x: event.clientX, y: event.clientY };
    const active = document.activeElement;
    if (active === this.textInput) return;
    if (active !== this.canvas && active instanceof Element) {
      const hidden = active.closest('[hidden], [aria-hidden="true"]');
      const closedToolbar = active.closest(
        '[data-session-toolbar][data-tool-open="false"]',
      );
      const editing = active.closest(
        'input,textarea,select,[contenteditable="true"],[role="menu"]',
      );
      // 菜单收起后的按钮焦点可交还画面；正在操作的表单和菜单仍保留焦点。
      if (!hidden && (editing || (active.closest('button') && !closedToolbar)))
        return;
    }
    this.focusInput();
  };

  private leave = () => {
    this.pointerInside = false;
    // legacy keeps the historical hover-release behaviour. The local/remote
    // modes release on real focus loss only, matching a native remote window.
    if (this.inputMode !== 'legacy') return;
    if (this.buttons.size) return;
    this.release();
    if (document.activeElement === this.canvas) this.canvas.blur();
    if (document.activeElement === this.textInput) this.textInput.blur();
  };

  private syncButtons(event: PointerEvent) {
    for (const button of [1, 2, 4]) {
      const down = !!(event.buttons & button);
      if (down === this.buttons.has(button)) continue;
      if (down) this.buttons.add(button);
      else this.buttons.delete(button);
      this.send({
        mouseEvent: {
          mask: (down ? 1 : 2) | (button << 3),
          modifiers: modifiers(event),
        },
      });
    }
  }

  private pointerdown = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    if (event.button < 0 || event.button > 2) return;
    event.preventDefault();
    this.pointerPosition = { x: event.clientX, y: event.clientY };
    this.focusInput({ x: event.clientX, y: event.clientY });
    this.canvas.setPointerCapture(event.pointerId);
    this.pointermove(event);
    this.syncButtons(event);
  };

  private pointerup = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    if (!this.buttons.size) return;
    event.preventDefault();
    this.pointermove(event);
    if (!this.buttons.size && this.canvas.hasPointerCapture(event.pointerId))
      this.canvas.releasePointerCapture(event.pointerId);
  };

  private wheel = (event: WheelEvent) => {
    event.preventDefault();
    this.send({
      mouseEvent: {
        mask: 3,
        x: -Math.sign(event.deltaX),
        y: -Math.sign(event.deltaY),
        modifiers: modifiers(event),
      },
    });
  };

  release = () => {
    for (const key of this.keys.values())
      this.send({
        keyEvent: {
          ...key,
          down: false,
          mode: key.mode ?? hbb.KeyboardMode.Legacy,
        },
      });
    this.keys.clear();
    const uniqueMods: hbb.ControlKey[] = [];
    for (const mods of this.latchedForKeys.values()) {
      for (const mod of mods) {
        if (!uniqueMods.includes(mod)) uniqueMods.push(mod);
      }
    }
    for (let i = uniqueMods.length - 1; i >= 0; --i) {
      this.send({
        keyEvent: {
          controlKey: uniqueMods[i],
          down: false,
          mode: hbb.KeyboardMode.Legacy,
          modifiers: uniqueMods.slice(0, i),
        },
      });
    }
    this.latchedForKeys.clear();
    this.pendingModifiers.clear();
    this.releaseButtons();
    this.cancelComposition();
  };

  private releaseButtons = () => {
    for (const button of this.buttons)
      this.send({ mouseEvent: { mask: 2 | (button << 3) } });
    this.buttons.clear();
  };

  dispose() {
    this.release();
    this.removeTextInput();
    this.abort.abort();
  }
}
