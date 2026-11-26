# PitchBuzz Lite BLE protocol

The app requests devices with the `PitchBuzz` name prefix and the service UUID as an optional service, then subscribes to TX notifications before transfer.

| Item | UUID | Direction |
|---|---|---|
| Service | `7b1c0001-5a1f-4c3e-9b52-0a0f4d1b7e01` | — |
| RX characteristic | `7b1c0002-5a1f-4c3e-9b52-0a0f4d1b7e01` | App writes |
| TX characteristic | `7b1c0003-5a1f-4c3e-9b52-0a0f4d1b7e01` | Device notifies |

## Transfer

The app encodes `{"v":1,"songs":[...]}` as UTF-8 JSON. Each song contains `t` (title, at most 40 characters), `k` (key plus octave), `s` (`major`, `minor`, `majpent`, `minpent`, or `chromatic`), `w` (waveform), `b` (BPM), and `n` (normalized note names, including Sargam converted to western notes). The complete payload must be at most 8192 bytes and contain no more than 20 songs.

CRC32 uses the standard reflected polynomial `0xEDB88320`. The app writes `PB1 BEGIN <byte count> <8 lowercase hex CRC32 digits>\n` to RX, followed by the UTF-8 payload in sequential chunks of at most 180 bytes. Each write completes before the next begins.

The app listens on TX before writing. `OK` indicates success; replies beginning with `ERR` indicate failure. The app allows 10 seconds for a reply after sending and stops if the device disconnects. The demo transport exercises the same header, payload-length, and checksum flow.
