export type Scale = 'Major' | 'Natural minor' | 'Major pentatonic' | 'Minor pentatonic' | 'Chromatic'
export type Waveform = 'sine' | 'triangle' | 'square' | 'sawtooth'
export type DisplayMode = 'note' | 'sargam' | 'both'
export type SargamSpelling = 'Re-Dha' | 'Ri-Da'

export interface Song {
  id: string
  title: string
  key: string
  oct: number
  scale: Scale
  wave: Waveform
  bpm: number
  showOnDevice: boolean
  displayMode: DisplayMode
  sargamSpelling: SargamSpelling
  notes: string
  source?: 'manual' | 'imported' | 'detected' | 'example'
  createdAt: number
  updatedAt: number
}
