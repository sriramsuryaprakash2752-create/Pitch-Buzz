import { scaleIntervals } from './music.ts'
import type { Scale } from './types'

export const ANALYSIS_SAMPLE_RATE = 16_000
export const ANALYSIS_FRAME_SIZE = 1024
export const ANALYSIS_HOP_SIZE = 512
export const ANALYSIS_STEP_SECONDS = ANALYSIS_HOP_SIZE / ANALYSIS_SAMPLE_RATE

const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const supportedScales: Scale[] = ['Major', 'Natural minor', 'Major pentatonic', 'Minor pentatonic']

export interface NoteDurationEvent {
  midi: number | null
  durationSeconds: number
  beats: number
}

export interface KeyScaleSuggestion {
  key: string
  octave: number
  scale: Scale
  confidence: number
}

export interface AudioAnalysisResult {
  notes: string
  suggestions: KeyScaleSuggestion[]
  pitchedNoteCount: number
  frameCount: number
}

export interface AudioAnalysisRequest {
  type: 'analyze'
  channels: ArrayBuffer[]
  sampleRate: number
  startTime: number
  endTime: number
  bpm: number
}

export type AudioAnalysisResponse =
  | { type: 'progress'; progress: number }
  | { type: 'result'; result: AudioAnalysisResult }
  | { type: 'error'; error: string }

export function monoResample(
  channels: Float32Array[],
  sampleRate: number,
  startTime: number,
  endTime: number,
  targetRate = ANALYSIS_SAMPLE_RATE,
): Float32Array {
  if (!channels.length || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error('The audio stream has no usable samples.')
  }
  const sourceLength = Math.min(...channels.map(channel => channel.length))
  const start = Math.max(0, Math.floor(startTime * sampleRate))
  const end = Math.min(sourceLength, Math.ceil(endTime * sampleRate))
  if (end <= start) throw new Error('Choose an end time after the start time.')

  const outputLength = Math.floor((end - start) * targetRate / sampleRate)
  if (outputLength < ANALYSIS_FRAME_SIZE) {
    throw new Error('The selected range is too short. Choose at least 64 ms of audio.')
  }

  const output = new Float32Array(outputLength)
  const sourceStep = sampleRate / targetRate
  for (let index = 0; index < outputLength; index += 1) {
    const position = start + index * sourceStep
    const left = Math.floor(position)
    const right = Math.min(left + 1, end - 1)
    const fraction = position - left
    let value = 0
    for (const channel of channels) {
      value += channel[left] * (1 - fraction) + channel[right] * fraction
    }
    output[index] = value / channels.length
  }
  return output
}

export function yinPitch(
  frame: Float32Array,
  sampleRate = ANALYSIS_SAMPLE_RATE,
  minFrequency = 80,
  maxFrequency = 1000,
  threshold = 0.15,
): number | null {
  if (frame.length < 4 || sampleRate <= 0) return null
  let energy = 0
  for (const sample of frame) energy += sample * sample
  if (Math.sqrt(energy / frame.length) < 0.008) return null

  const minTau = Math.max(2, Math.floor(sampleRate / maxFrequency))
  const maxTau = Math.min(Math.floor(sampleRate / minFrequency), Math.floor(frame.length / 2))
  const difference = new Float64Array(maxTau + 1)
  const compareLength = frame.length - maxTau
  for (let tau = 1; tau <= maxTau; tau += 1) {
    let sum = 0
    for (let index = 0; index < compareLength; index += 1) {
      const delta = frame[index] - frame[index + tau]
      sum += delta * delta
    }
    difference[tau] = sum
  }

  const normalized = new Float64Array(maxTau + 1)
  normalized[0] = 1
  let cumulativeDifference = 0
  for (let tau = 1; tau <= maxTau; tau += 1) {
    cumulativeDifference += difference[tau]
    normalized[tau] = cumulativeDifference === 0 ? 1 : difference[tau] * tau / cumulativeDifference
  }

  let bestTau = -1
  for (let tau = minTau; tau <= maxTau; tau += 1) {
    if (normalized[tau] < threshold) {
      bestTau = tau
      while (bestTau < maxTau && normalized[bestTau + 1] < normalized[bestTau]) bestTau += 1
      break
    }
  }
  if (bestTau < 0 || normalized[bestTau] > 0.25) return null

  const previous = normalized[Math.max(1, bestTau - 1)]
  const current = normalized[bestTau]
  const next = normalized[Math.min(maxTau, bestTau + 1)]
  const denominator = 2 * (previous - 2 * current + next)
  const adjustment = denominator === 0 ? 0 : (previous - next) / denominator
  const refinedTau = bestTau + Math.max(-1, Math.min(1, adjustment))
  const frequency = sampleRate / refinedTau
  return frequency >= minFrequency && frequency <= maxFrequency ? frequency : null
}

export function frequencyToNote(frequency: number): { name: string; midi: number } | null {
  if (!Number.isFinite(frequency) || frequency <= 0) return null
  const midi = Math.round(69 + 12 * Math.log2(frequency / 440))
  if (midi < 0 || midi > 127) return null
  return { name: `${noteNames[midi % 12]}${Math.floor(midi / 12) - 1}`, midi }
}

export function midiToNoteName(midi: number): string {
  return `${noteNames[midi % 12]}${Math.floor(midi / 12) - 1}`
}

export function medianFilter(values: Array<number | null>, windowSize = 5): Array<number | null> {
  const radius = Math.max(0, Math.floor(windowSize / 2))
  return values.map((value, index) => {
    if (value === null) return null
    const nearby = values.slice(Math.max(0, index - radius), Math.min(values.length, index + radius + 1))
      .filter((item): item is number => item !== null)
      .sort((a, b) => a - b)
    const middle = Math.floor(nearby.length / 2)
    return nearby.length % 2 ? nearby[middle] : (nearby[middle - 1] + nearby[middle]) / 2
  })
}

export function calculateNoteDurations(
  midiFrames: Array<number | null>,
  bpm: number,
  stepSeconds = ANALYSIS_STEP_SECONDS,
  minimumNoteSeconds = 0.08,
): NoteDurationEvent[] {
  if (!Number.isFinite(bpm) || bpm <= 0) throw new Error('Tempo must be positive to calculate note durations.')
  const segments: Array<{ midi: number | null; durationSeconds: number }> = []
  for (const midi of midiFrames) {
    const previous = segments[segments.length - 1]
    if (previous && previous.midi === midi) previous.durationSeconds += stepSeconds
    else segments.push({ midi, durationSeconds: stepSeconds })
  }

  const filtered = segments.map(segment => segment.midi !== null && segment.durationSeconds < minimumNoteSeconds
    ? { ...segment, midi: null }
    : segment)
  const merged: Array<{ midi: number | null; durationSeconds: number }> = []
  for (const segment of filtered) {
    const previous = merged[merged.length - 1]
    if (previous && previous.midi === segment.midi) previous.durationSeconds += segment.durationSeconds
    else merged.push({ ...segment })
  }

  return merged.flatMap(segment => {
    let remainingBeats = Math.max(0.25, Math.round(segment.durationSeconds * bpm / 60 * 4) / 4)
    const events: NoteDurationEvent[] = []
    while (remainingBeats > 0) {
      const beats = Math.min(16, remainingBeats)
      events.push({ midi: segment.midi, durationSeconds: beats * 60 / bpm, beats })
      remainingBeats -= beats
    }
    return events
  })
}

export function suggestKeyScales(events: NoteDurationEvent[]): KeyScaleSuggestion[] {
  const notes = events.filter((event): event is NoteDurationEvent & { midi: number } => event.midi !== null)
  if (!notes.length) return []
  const weights = new Array<number>(12).fill(0)
  const notesByPitchClass = new Map<number, number[]>()
  let totalWeight = 0
  for (const event of notes) {
    const weight = event.durationSeconds
    const pitchClass = event.midi % 12
    weights[pitchClass] += weight
    totalWeight += weight
    notesByPitchClass.set(pitchClass, [...(notesByPitchClass.get(pitchClass) ?? []), event.midi])
  }

  const candidates: Array<KeyScaleSuggestion & { score: number }> = []
  for (let tonic = 0; tonic < 12; tonic += 1) {
    for (const scale of supportedScales) {
      const intervals = scaleIntervals[scale]
      const classes = new Set(intervals.map(interval => (tonic + interval) % 12))
      const covered = [...classes].reduce((sum, pitch) => sum + weights[pitch], 0) / totalWeight
      const tonicWeight = weights[tonic] / totalWeight
      const fifthWeight = weights[(tonic + 7) % 12] / totalWeight
      const observedClasses = [...classes].filter(pitch => weights[pitch] > 0).length
      const scaleFit = observedClasses / intervals.length
      const score = covered * 0.75 + tonicWeight * 0.17 + fifthWeight * 0.08 + scaleFit * 0.1
      const tonicNotes = notesByPitchClass.get(tonic) ?? []
      const octaves = tonicNotes.map(midi => Math.floor(midi / 12) - 1).sort((a, b) => a - b)
      const octave = octaves.length ? Math.max(1, Math.min(8, octaves[Math.floor(octaves.length / 2)])) : 4
      candidates.push({ key: noteNames[tonic], octave, scale, confidence: Math.round(Math.min(1, score / 1.1) * 100), score })
    }
  }

  return candidates.sort((a, b) => b.score - a.score).slice(0, 3)
    .map(suggestion => ({
      key: suggestion.key,
      octave: suggestion.octave,
      scale: suggestion.scale,
      confidence: suggestion.confidence,
    }))
}
