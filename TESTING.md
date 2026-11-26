# Testing

## Build checks

- `npm run build` runs the TypeScript project build and production bundle.
- `npm run lint` checks the source with Oxlint.
- `npm test` runs the focused note, payload, playback-timing, and audio-analysis unit tests.

## Manual workflow checks

- Create, edit, duplicate, delete, select, and reload songs; confirm local-storage persistence and inline delete confirmation.
- Verify note parsing, Sargam conversion, scale warnings, invalid-note errors, note buttons, and the C1–C8 range.
- Preview a valid song after a click; verify pitch/duration placement, dashed tonic line, note highlighting, rests, all four waveforms, pause/resume/stop, and optional key drone.
- Import a short MP3/WAV/M4A sample; verify default range/tempo, progress and cancellation, generated notes, scale suggestions, preview sound, and editor handoff.
- Verify unsupported codecs, invalid time ranges, and files over 20 MB produce clear errors.
- Import JSON and text files, inspect per-song validation, and export the library.
- Connect to a real device in a Web Bluetooth browser, or use the demo device to validate transfer success and retry handling.
- Check the responsive layout at 390 px and desktop widths, keyboard focus visibility, and system light/dark themes.
