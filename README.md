# PitchBuzz Companion

PitchBuzz Companion is a mobile-first PWA for composing songs, previewing them with Web Audio, and sending them to PitchBuzz Lite over Web Bluetooth. Songs are stored in browser local storage and can be imported from JSON or plain text and exported as JSON.

The app includes note and Sargam parsing, scale warnings, a piano-roll preview, real and simulated Bluetooth transports, and three editable example songs. Web Bluetooth requires a supported browser and a secure context; Safari and iPhone users can use the demo transport.

## Development

```bash
npm install
npm run dev
npm run build
npm run lint
npm test
```

Real-device Bluetooth and the demo use the same chunked transfer protocol. The device UUIDs and payload format are documented in [BLE_PROTOCOL.md](./BLE_PROTOCOL.md).
