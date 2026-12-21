/** @jest-environment jsdom */
import './dom-test-encoding';
import { afterEach, expect, test } from '@jest/globals';
import { hbb } from '../protocol';
import { RemoteInput, type RemoteInputOptions } from './input';

const handlers: RemoteInput[] = [];
afterEach(() => {
  for (const handler of handlers.splice(0)) handler.dispose();
  document.body.replaceChildren();
});

type Mod = 'Control' | 'Alt' | 'Shift' | 'Meta';
const modifierEvents: Record<Mod, { code: string; key: string }> = {
  Control: { code: 'ControlLeft', key: 'Control' },
  Alt: { code: 'AltLeft', key: 'Alt' },
  Shift: { code: 'ShiftLeft', key: 'Shift' },
  Meta: { code: 'MetaLeft', key: 'Meta' },
};

function setup(options: RemoteInputOptions) {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  canvas.tabIndex = 0;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect;
  canvas.setPointerCapture = () => {};
  canvas.hasPointerCapture = () => false;
  const sent: { keyEvent?: hbb.IKeyEvent }[] = [];
  const handler = new RemoteInput(
    canvas,
    { x: 0, y: 0, width: 800, height: 600 },
    (value) => sent.push(value),
    undefined,
    'Win32',
    undefined,
    options,
  );
  handlers.push(handler);
  canvas.dispatchEvent(new Event('pointerenter'));
  const input =
    options.inputMode === 'local'
      ? (document.querySelector(
          'textarea[data-web-client-ime]',
        ) as HTMLTextAreaElement)
      : canvas;
  return { canvas, input, sent, handler };
}

function flags(mods: Mod[]) {
  return {
    ctrlKey: mods.includes('Control'),
    altKey: mods.includes('Alt'),
    shiftKey: mods.includes('Shift'),
    metaKey: mods.includes('Meta'),
  };
}

function pressChord(
  target: HTMLElement,
  mods: Mod[],
  key: { code: string; key: string },
) {
  const base = flags(mods);
  for (const mod of mods) {
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        ...modifierEvents[mod],
        ...base,
        bubbles: true,
        cancelable: true,
      }),
    );
  }
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      ...key,
      ...base,
      bubbles: true,
      cancelable: true,
    }),
  );
  target.dispatchEvent(
    new KeyboardEvent('keyup', { ...key, ...base, bubbles: true }),
  );
  for (const mod of [...mods].reverse()) {
    target.dispatchEvent(
      new KeyboardEvent('keyup', {
        ...modifierEvents[mod],
        ...base,
        bubbles: true,
      }),
    );
  }
}

test('本机输入法模式快捷键矩阵：修饰键显式按下/抬起，主键按预期发送', () => {
  const { input, sent } = setup({ inputMode: 'local', onText: () => {} });
  const cases: {
    mods: Mod[];
    key: { code: string; key: string };
    expected: hbb.IKeyEvent;
  }[] = [
    {
      mods: ['Control'],
      key: { code: 'KeyC', key: 'c' },
      expected: { chr: 99, modifiers: [hbb.ControlKey.Control] },
    },
    {
      mods: ['Control', 'Shift'],
      key: { code: 'KeyZ', key: 'Z' },
      expected: {
        chr: 122,
        modifiers: [hbb.ControlKey.Control, hbb.ControlKey.Shift],
      },
    },
    {
      mods: ['Alt'],
      key: { code: 'Tab', key: 'Tab' },
      expected: {
        controlKey: hbb.ControlKey.Tab,
        modifiers: [hbb.ControlKey.Alt],
      },
    },
    {
      mods: ['Control', 'Shift'],
      key: { code: 'Escape', key: 'Escape' },
      expected: {
        controlKey: hbb.ControlKey.Escape,
        modifiers: [hbb.ControlKey.Control, hbb.ControlKey.Shift],
      },
    },
    {
      mods: [],
      key: { code: 'F11', key: 'F11' },
      expected: { controlKey: hbb.ControlKey.F11 },
    },
  ];
  for (const item of cases) {
    sent.length = 0;
    pressChord(input, item.mods, item.key);
    const main = sent.find(
      (event) =>
        event.keyEvent?.down &&
        event.keyEvent?.modifiers?.length === item.mods.length,
    )?.keyEvent;
    expect(main).toMatchObject({ ...item.expected, down: true });
    for (const mod of item.mods) {
      const controlKey =
        mod === 'Control'
          ? hbb.ControlKey.Control
          : mod === 'Alt'
            ? hbb.ControlKey.Alt
            : mod === 'Shift'
              ? hbb.ControlKey.Shift
              : hbb.ControlKey.Meta;
      expect(
        sent.some(
          (event) =>
            event.keyEvent?.controlKey === controlKey &&
            event.keyEvent?.down === true,
        ),
      ).toBe(true);
      expect(
        sent.some(
          (event) =>
            event.keyEvent?.controlKey === controlKey &&
            event.keyEvent?.down === false,
        ),
      ).toBe(true);
    }
  }
});

test('远端按键模式快捷键矩阵：Windows Map 键码覆盖 Ctrl/Alt/Meta/功能键', () => {
  const { input, sent } = setup({
    inputMode: 'remote',
    peerPlatform: 'Windows',
  });
  const cases: {
    mods: Mod[];
    key: { code: string; key: string };
    chr: number;
  }[] = [
    { mods: ['Control'], key: { code: 'KeyC', key: 'c' }, chr: 46 },
    { mods: ['Alt'], key: { code: 'Tab', key: 'Tab' }, chr: 15 },
    { mods: ['Meta'], key: { code: 'KeyE', key: 'e' }, chr: 18 },
    {
      mods: ['Control', 'Shift'],
      key: { code: 'Escape', key: 'Escape' },
      chr: 1,
    },
  ];
  for (const item of cases) {
    sent.length = 0;
    pressChord(input, item.mods, item.key);
    expect(
      sent.find(
        (event) =>
          event.keyEvent?.mode === hbb.KeyboardMode.Map &&
          event.keyEvent?.down &&
          event.keyEvent?.chr === item.chr,
      )?.keyEvent,
    ).toMatchObject({ chr: item.chr, mode: hbb.KeyboardMode.Map });
  }
});

test('窗口失焦和 pagehide 立即释放远端修饰键', () => {
  const { input, sent } = setup({ inputMode: 'local', onText: () => {} });
  input.dispatchEvent(
    new KeyboardEvent('keydown', {
      code: 'ControlLeft',
      key: 'Control',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }),
  );
  window.dispatchEvent(new Event('blur'));
  expect(sent.at(-1)?.keyEvent).toMatchObject({
    controlKey: hbb.ControlKey.Control,
    down: false,
  });

  sent.length = 0;
  input.dispatchEvent(
    new KeyboardEvent('keydown', {
      code: 'AltLeft',
      key: 'Alt',
      altKey: true,
      bubbles: true,
      cancelable: true,
    }),
  );
  window.dispatchEvent(new Event('pagehide'));
  expect(sent.at(-1)?.keyEvent).toMatchObject({
    controlKey: hbb.ControlKey.Alt,
    down: false,
  });
});
