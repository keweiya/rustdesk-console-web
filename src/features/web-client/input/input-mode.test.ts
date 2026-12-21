/** @jest-environment jsdom */
import { afterEach, expect, test } from '@jest/globals';
import {
  defaultInputMode,
  INPUT_MODE_STORAGE_KEY,
  readInputMode,
  writeInputMode,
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
