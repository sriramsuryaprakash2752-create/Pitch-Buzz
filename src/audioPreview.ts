import type { ParsedNote } from './music'
import type { Waveform } from './types'

export interface PlaybackEvent {
  index: number
  note: ParsedNote
  startBeat: number
}

export interface PlaybackPlan {
  beatSeconds: number
  totalBeats: number
  events: PlaybackEvent[]
}

export function buildPlaybackPlan(notes: ParsedNote[], bpm: number): PlaybackPlan {
  if (!Number.isInteger(bpm) || bpm < 30 || bpm > 240) {
    throw new Error('Tempo must be a whole number from 30 to 240 BPM.')
  }
  if (!notes.length) throw new Error('Add notes before previewing this song.')
  let totalBeats = 0
  const events = notes.map((note, index) => {
    const event = { index, note, startBeat: totalBeats }
    totalBeats += note.beats
    return event
  })
  return { beatSeconds: 60 / bpm, totalBeats, events }
}

export function midiFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12)
}

export function schedulePreviewAudio(
  context: AudioContext,
  plan: PlaybackPlan,
  waveform: Waveform,
  startTime: number,
  droneMidi?: number,
): OscillatorNode[] {
  const sources: OscillatorNode[] = []
  const endTime = startTime + plan.totalBeats * plan.beatSeconds

  if (droneMidi !== undefined) {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = waveform
    oscillator.frequency.value = midiFrequency(droneMidi)
    gain.gain.value = 0.035
    oscillator.connect(gain).connect(context.destination)
    oscillator.start(startTime)
    oscillator.stop(endTime + 0.05)
    sources.push(oscillator)
  }

  for (const { note, startBeat } of plan.events) {
    if (note.rest) continue
    const start = startTime + startBeat * plan.beatSeconds
    const end = start + note.beats * plan.beatSeconds
    const length = end - start
    const attack = Math.min(0.01, length * 0.2)
    const release = Math.min(0.02, length * 0.2)
    const oscillator = context.createOscillator()
    const gain = context.createGain()

    oscillator.type = waveform
    oscillator.frequency.value = midiFrequency(note.midi)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.linearRampToValueAtTime(0.16, start + attack)
    gain.gain.setValueAtTime(0.12, end - release)
    gain.gain.linearRampToValueAtTime(0.0001, end)
    oscillator.connect(gain).connect(context.destination)
    oscillator.start(start)
    oscillator.stop(end + 0.005)
    sources.push(oscillator)
  }

  return sources
}
