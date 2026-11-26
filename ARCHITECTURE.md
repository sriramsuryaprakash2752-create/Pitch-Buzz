# Architecture

- React + TypeScript + Vite with Tailwind CSS, Motion, and Lucide React
- Responsive navigation for connect, library, editor, preview, import, and transfer screens
- `songStore.ts` persists songs in local storage and seeds the example library
- `music.ts` contains pure note parsing, Sargam conversion and spelling preferences, scale analysis, payload building, and CRC32 helpers
- `audioPreview.ts` builds beat-based playback plans and schedules Web Audio oscillators for notes, rests, waveforms, and the tonic drone
- `audioAnalysis.ts` contains mono resampling, YIN pitch detection, median smoothing, note-duration quantization, and key/scale suggestions
- `audioAnalysis.worker.ts` runs per-frame audio analysis off the UI thread; decoding remains in the browser's Web Audio API on the main thread
- `bluetooth.ts` defines the shared `DeviceTransport` interface, real GATT transport, and protocol-validating demo transport
- `tests/music.test.mjs` exercises note parsing, audio pitch/duration analysis, suggestions, payload conversion, CRC32, and playback timing
- `vite-plugin-pwa` provides the installable app shell and offline assets
