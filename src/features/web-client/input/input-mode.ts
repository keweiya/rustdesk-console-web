export type InputMode = 'local' | 'remote';

export const INPUT_MODE_STORAGE_KEY = 'webClient.inputMode';

function isInputMode(value: unknown): value is InputMode {
  return value === 'local' || value === 'remote';
}

export function defaultInputMode(): InputMode {
  if (typeof window === 'undefined') return 'local';
  try {
    if (window.matchMedia?.('(pointer: coarse)').matches) return 'remote';
  } catch {
    // Fall back to the desktop default when media queries are unavailable.
  }
  return 'local';
}

export function readInputMode(): InputMode {
  try {
    const stored = window.localStorage?.getItem(INPUT_MODE_STORAGE_KEY);
    if (isInputMode(stored)) return stored;
  } catch {
    // Restricted storage: use the default mode.
  }
  return defaultInputMode();
}

export function writeInputMode(mode: InputMode) {
  try {
    window.localStorage?.setItem(INPUT_MODE_STORAGE_KEY, mode);
  } catch {
    // Restricted storage: the choice remains active for this session.
  }
}

export type PasteShortcutMode = 'local' | 'remote';

export const PASTE_SHORTCUT_STORAGE_KEY = 'webClient.pasteShortcutMode';

function isPasteShortcutMode(value: unknown): value is PasteShortcutMode {
  return value === 'local' || value === 'remote';
}

export function readPasteShortcutMode(): PasteShortcutMode {
  try {
    const stored = window.localStorage?.getItem(PASTE_SHORTCUT_STORAGE_KEY);
    if (isPasteShortcutMode(stored)) return stored;
  } catch {
    // Restricted storage: use the native-like default.
  }
  return 'remote';
}

export function writePasteShortcutMode(mode: PasteShortcutMode) {
  try {
    window.localStorage?.setItem(PASTE_SHORTCUT_STORAGE_KEY, mode);
  } catch {
    // Restricted storage: the choice remains active for this session.
  }
}
