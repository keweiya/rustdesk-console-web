/** @jest-environment jsdom */
import { afterEach, expect, test } from '@jest/globals';
import {
  defaultInputMode,
  INPUT_MODE_STORAGE_KEY,
  PASTE_SHORTCUT_STORAGE_KEY,
  readInputMode,
  readPasteShortcutMode,
  writeInputMode,
  writePasteShortcutMode,
} from './input-mode';

afterEach(() => {
  window.localStorage.clear();
});

test('输入模式持久化并忽略无效值', () => {
  window.localStorage.setItem(INPUT_MODE_STORAGE_KEY, 'remote');
  expect(readInputMode()).toBe('remote');
  writeInputMode('local');
  expect(window.localStorage.getItem(INPUT_MODE_STORAGE_KEY)).toBe('local');
  window.localStorage.setItem(INPUT_MODE_STORAGE_KEY, 'invalid');
  expect(readInputMode()).toBe(defaultInputMode());
});

test('Ctrl+V 行为持久化，默认发送到远端', () => {
  expect(readPasteShortcutMode()).toBe('remote');
  window.localStorage.setItem(PASTE_SHORTCUT_STORAGE_KEY, 'local');
  expect(readPasteShortcutMode()).toBe('local');
  writePasteShortcutMode('remote');
  expect(window.localStorage.getItem(PASTE_SHORTCUT_STORAGE_KEY)).toBe(
    'remote',
  );
  window.localStorage.setItem(PASTE_SHORTCUT_STORAGE_KEY, 'invalid');
  expect(readPasteShortcutMode()).toBe('remote');
});
