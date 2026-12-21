# Input modes, focus capture, and shortcuts

The web client has two input modes. Both are available from **Keyboard and mouse → Input mode**.

| Mode | Text path | Best for |
| --- | --- | --- |
| Local input method | The browser's IME composes text; committed Unicode text is sent to the remote device | Typing Chinese, Japanese, Korean, and other IME text |
| Remote keys | Physical keys are sent in RustDesk Map mode using the remote platform's keycode table | Remote IME candidates, VM consoles, BIOS, games, terminals, and IDEs |

## Focus model

Keyboard capture belongs to the remote viewport, not to the whole browser page.

- Clicking or focusing the remote viewport activates capture.
- Moving the pointer out of the viewport does not release capture; the native remote window behaves the same way.
- Clicking a toolbar control, moving focus to another field, switching tabs, minimizing the window, `window.blur`, `pagehide`, and a hidden document release every remote key and modifier immediately.
- Returning focus to the viewport starts a fresh capture; previously held keys are not replayed.
- No host keyboard layout, registry, or OS input-method setting is changed.

## Modifier and shortcut routing

In Local input method mode:

- `Ctrl`, `Alt`, and `Meta` are sent as explicit key-down/key-up events.
- `Shift` is sent only when the next key is a shortcut or non-text key; plain uppercase typing stays local to the IME.
- While an IME composition is active, modifier and shortcut keys are left to the local IME.
- `Ctrl+V` has two policies: **Local clipboard paste** sends the local clipboard content, while **Send Ctrl+V to remote** sends the chord to the remote application and uses the remote clipboard.
- `Ctrl+C`, `Ctrl+X`, `Ctrl+A`, `Ctrl+Z`, `Ctrl+Shift+...`, `Alt+Tab`, `Shift+Tab`, function keys, navigation keys, and other page-visible chords are forwarded with paired modifier state.

In Remote keys mode, modifiers and keys are sent as physical Map-mode events for Windows, Linux, macOS, and Android peers.

## Browser and OS reserved keys

A normal page cannot receive every system chord. Use fullscreen with Keyboard Lock when the browser supports it, or use the quick-shortcut buttons in the Keyboard and mouse panel as a fallback:

- `Ctrl+Alt+Del`
- `Alt+Tab`
- `Win+L`
- `Ctrl+Shift+Esc`
- `Win`, `Win+D`, `Win+E`, `Win+R`
- `Alt+F4`, `Ctrl+W`, `Ctrl+T`

`Ctrl+Alt+Del`, `Win+L`, and some `Alt+Tab` paths may remain owned by the host operating system even in fullscreen. The macro buttons send the corresponding remote key sequence without changing host settings.

## Manual real-device matrix

Run this matrix on the built image before production use:

| Shortcut | Web local IME | Web remote keys | Native app |
| --- | --- | --- | --- |
| Chinese/Japanese/Korean composition | Must pass | Remote IME must pass | Must pass |
| `Ctrl+C`, `Ctrl+X`, `Ctrl+A`, `Ctrl+Z` | Must pass | Must pass | Must pass |
| `Ctrl+V` | Pass in both policies | Must pass | Must pass |
| `Ctrl+Shift+Z`, `Ctrl+Shift+Esc` | Must pass | Must pass | Must pass |
| `Alt+Tab`, `Shift+Tab` | Fullscreen lock or macro | Fullscreen lock or macro | App shortcut/macro |
| `Ctrl+Alt+Del`, `Win+L` | Macro | Macro | App shortcut/macro |
| Click toolbar / switch tab / window blur | Release all remote modifiers | Release all remote modifiers | Release all remote modifiers |
| Pointer leaves viewport without focus loss | Capture remains | Capture remains | Capture remains |

Test each row against Windows, Linux, and macOS peers. Browser-owned chords are expected to depend on fullscreen Keyboard Lock support and the host OS.
