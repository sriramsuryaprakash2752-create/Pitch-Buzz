import { crc32 } from './music'

export const PITCHBUZZ_SERVICE = '7b1c0001-5a1f-4c3e-9b52-0a0f4d1b7e01'
const RX_CHARACTERISTIC = '7b1c0002-5a1f-4c3e-9b52-0a0f4d1b7e01'
const TX_CHARACTERISTIC = '7b1c0003-5a1f-4c3e-9b52-0a0f4d1b7e01'

export interface DeviceTransport {
  write(bytes: Uint8Array): Promise<void>
  onNotify(callback: (message: string) => void): () => void
  onDisconnect(callback: () => void): () => void
  close(): void
}

interface GattCharacteristic extends EventTarget {
  value?: DataView
  startNotifications(): Promise<GattCharacteristic>
  writeValueWithResponse?(value: BufferSource): Promise<void>
  writeValue?(value: BufferSource): Promise<void>
}

interface GattService {
  getCharacteristic(uuid: string): Promise<GattCharacteristic>
}

interface GattServer {
  connect(): Promise<GattServer>
  getPrimaryService(uuid: string): Promise<GattService>
  disconnect(): void
}

interface BluetoothDevice extends EventTarget {
  name?: string
  gatt?: GattServer
}

interface BluetoothAPI {
  requestDevice(options: { filters: { namePrefix: string }[]; optionalServices: string[] }): Promise<BluetoothDevice>
}

export async function connectPitchBuzz(): Promise<{ transport: DeviceTransport; name: string }> {
  const bluetooth = (navigator as Navigator & { bluetooth?: BluetoothAPI }).bluetooth
  if (!bluetooth) throw new Error('Web Bluetooth is unavailable in this browser. Use demo mode instead.')
  const device = await bluetooth.requestDevice({
    filters: [{ namePrefix: 'PitchBuzz' }],
    optionalServices: [PITCHBUZZ_SERVICE],
  })
  if (!device.gatt) throw new Error('This device does not support Bluetooth GATT.')
  const server = await device.gatt.connect()
  const service = await server.getPrimaryService(PITCHBUZZ_SERVICE)
  const rx = await service.getCharacteristic(RX_CHARACTERISTIC)
  const tx = await service.getCharacteristic(TX_CHARACTERISTIC)
  await tx.startNotifications()

  const notifications = new Set<(message: string) => void>()
  const disconnects = new Set<() => void>()
  const handleNotification = (event: Event) => {
    const value = (event.target as GattCharacteristic).value
    if (!value) return
    const message = new TextDecoder().decode(value).trim()
    notifications.forEach(callback => callback(message))
  }
  const handleDisconnect = () => disconnects.forEach(callback => callback())
  tx.addEventListener('characteristicvaluechanged', handleNotification)
  device.addEventListener('gattserverdisconnected', handleDisconnect)

  return {
    name: device.name || 'PitchBuzz device',
    transport: {
      async write(bytes) {
        const copy = bytes.slice()
        if (rx.writeValueWithResponse) await rx.writeValueWithResponse(copy)
        else if (rx.writeValue) await rx.writeValue(copy)
        else throw new Error('This browser cannot write to the PitchBuzz device.')
      },
      onNotify(callback) {
        notifications.add(callback)
        return () => notifications.delete(callback)
      },
      onDisconnect(callback) {
        disconnects.add(callback)
        return () => disconnects.delete(callback)
      },
      close() {
        tx.removeEventListener('characteristicvaluechanged', handleNotification)
        device.removeEventListener('gattserverdisconnected', handleDisconnect)
        server.disconnect()
      },
    },
  }
}

export class DemoTransport implements DeviceTransport {
  private callbacks = new Set<(message: string) => void>()
  private disconnectCallbacks = new Set<() => void>()
  private header = ''
  private received: number[] = []
  private expectedBytes = 0
  private expectedCrc = 0
  private closed = false

  async write(bytes: Uint8Array): Promise<void> {
    if (this.closed) throw new Error('The demo device is disconnected.')
    if (!this.header) {
      this.header = new TextDecoder().decode(bytes)
      const match = /^PB1 BEGIN (\d+) ([0-9a-f]{8})\n$/.exec(this.header)
      if (!match) {
        this.respond('ERR header')
        return
      }
      this.expectedBytes = Number(match[1])
      this.expectedCrc = Number.parseInt(match[2], 16)
      return
    }

    this.received.push(...bytes)
    if (this.received.length >= this.expectedBytes) {
      const payload = Uint8Array.from(this.received)
      this.respond(payload.length === this.expectedBytes && crc32(payload) === this.expectedCrc ? 'OK' : 'ERR crc')
      this.header = ''
      this.received = []
    }
  }

  onNotify(callback: (message: string) => void): () => void {
    this.callbacks.add(callback)
    return () => this.callbacks.delete(callback)
  }

  onDisconnect(callback: () => void): () => void {
    this.disconnectCallbacks.add(callback)
    return () => this.disconnectCallbacks.delete(callback)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.disconnectCallbacks.forEach(callback => callback())
  }

  private respond(message: string): void {
    window.setTimeout(() => this.callbacks.forEach(callback => callback(message)), 80)
  }
}

export function encodeHeader(byteCount: number, checksum: number): Uint8Array {
  return new TextEncoder().encode(`PB1 BEGIN ${byteCount} ${checksum.toString(16).padStart(8, '0')}\n`)
}
