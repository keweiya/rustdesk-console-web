/** @jest-environment jsdom */
import '@/features/web-client/input/dom-test-encoding';
import { afterEach, expect, jest, test } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { DEFAULT_INPUT_MAPPING } from '@/features/web-client/input/mapping';
import type { TextFn } from './types';
import { InputIslandPanel } from './components/panels/InputIslandPanel';

const text: TextFn = (_key, fallback, values) => {
  let value = fallback;
  for (const [name, replacement] of Object.entries(values ?? {}))
    value = value.replaceAll(`{${name}}`, String(replacement));
  return value;
};

afterEach(() => {
  cleanup();
});

test('键鼠面板可切换本机输入法与远端按键模式', () => {
  const onChange = jest.fn();
  const onPasteChange = jest.fn();
  const { rerender } = render(
    <InputIslandPanel
      open
      text={text}
      displayReady
      inputAllowed
      sasEnabled
      captureState="idle"
      captureMessage="Shortcuts are not captured"
      fullscreen={false}
      onToggleCapture={() => {}}
      inputMapping={DEFAULT_INPUT_MAPPING}
      onUpdateInputMapping={() => {}}
      inputMode="local"
      onInputModeChange={onChange}
      pasteShortcutMode="remote"
      onPasteShortcutModeChange={onPasteChange}
      onOpenScreenKeyboard={() => {}}
      touchMode="pointer"
      onTouchModeChange={() => {}}
      post={() => {}}
    />,
  );
  const local = screen.getByRole('button', { name: 'Local input method' });
  const remote = screen.getByRole('button', { name: 'Remote keys' });
  expect(local.getAttribute('aria-pressed')).toBe('true');
  expect(remote.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(remote);
  expect(onChange).toHaveBeenCalledWith('remote');
  const remotePaste = screen.getByRole('button', {
    name: 'Send Ctrl+V to remote',
  });
  expect(remotePaste.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(
    screen.getByRole('button', { name: 'Local clipboard paste' }),
  );
  expect(onPasteChange).toHaveBeenCalledWith('local');

  rerender(
    <InputIslandPanel
      open
      text={text}
      displayReady
      inputAllowed
      sasEnabled
      captureState="idle"
      captureMessage="Shortcuts are not captured"
      fullscreen={false}
      onToggleCapture={() => {}}
      inputMapping={DEFAULT_INPUT_MAPPING}
      onUpdateInputMapping={() => {}}
      inputMode="remote"
      onInputModeChange={onChange}
      pasteShortcutMode="local"
      onPasteShortcutModeChange={onPasteChange}
      onOpenScreenKeyboard={() => {}}
      touchMode="pointer"
      onTouchModeChange={() => {}}
      post={() => {}}
    />,
  );
  expect(
    screen
      .getByRole('button', { name: 'Remote keys' })
      .getAttribute('aria-pressed'),
  ).toBe('true');
});
