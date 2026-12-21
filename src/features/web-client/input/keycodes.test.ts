import { expect, test } from '@jest/globals';
import { mapKeycode } from './keycodes';

test('Map 模式键码按远端平台解析并覆盖常见物理键', () => {
  expect(mapKeycode('Windows', 'KeyA')).toBe(30);
  expect(mapKeycode('Linux', 'KeyA')).toBe(38);
  expect(mapKeycode('Mac OS', 'KeyA')).toBe(0);
  expect(mapKeycode('Windows', 'Numpad1')).toBe(79);
  expect(mapKeycode('Linux', 'ControlLeft')).toBe(37);
  expect(mapKeycode('Mac OS', 'MetaLeft')).toBe(55);
  expect(mapKeycode('Android', 'KeyA')).toBe(29);
  expect(mapKeycode('Unknown', 'KeyA')).toBeUndefined();
  expect(mapKeycode(undefined, 'KeyA')).toBeUndefined();
});
