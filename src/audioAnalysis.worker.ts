/// <reference lib="webworker" />

import {
  ANALYSIS_FRAME_SIZE,
  ANALYSIS_HOP_SIZE,
  ANALYSIS_SAMPLE_RATE,
  calculateNoteDurations,
  frequencyToNote,
  medianFilter,
  midiToNoteName,
  monoResample,
  suggestKeyScales,
  yinPitch,
} from './audioAnalysis'
import type { AudioAnalysisRequest, AudioAnalysisResponse } from './audioAnalysis'

const workerScope = self as unknown as DedicatedWorkerGlobalScope

workerScope.onmessage = async (event: MessageEvent<AudioAnalysisRequest>) => {
  const request = event.data
  if (request.type !== 'analyze') return

  try {
    const channels = request.channels.map(buffer => new Float32Array(buffer))
    const mono = monoResample(channels, request.sampleRate, request.startTime, request.endTime)
    const frameCount = Math.floor((mono.length - ANALYSIS_FRAME_SIZE) / ANALYSIS_HOP_SIZE) + 1
    const pitches: Array<number | null> = []

    workerScope.postMessage({ type: 'progress', progress: 5 } satisfies AudioAnalysisResponse)
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
      const offset = frameIndex * ANALYSIS_HOP_SIZE
      const frequency = yinPitch(mono.subarray(offset, offset + ANALYSIS_FRAME_SIZE), ANALYSIS_SAMPLE_RATE)
      pitches.push(frequency === null ? null : frequencyToNote(frequency)?.midi ?? null)
      if (frameIndex % 12 === 0) {
        workerScope.postMessage({
          type: 'progress',
          progress: 5 + Math.round((frameIndex + 1) / frameCount * 84),
        } satisfies AudioAnalysisResponse)
        await new Promise<void>(resolve => setTimeout(resolve, 0))
      }
    }

    const smoothed = medianFilter(pitches)
    const events = calculateNoteDurations(smoothed, request.bpm)
    const notes = events.map(note => `${note.midi === null ? 'R' : midiToNoteName(note.midi)}:${note.beats}`).join(' ')
    const result = {
      notes,
      suggestions: suggestKeyScales(events),
      pitchedNoteCount: events.filter(note => note.midi !== null).length,
      frameCount,
    }
    workerScope.postMessage({ type: 'progress', progress: 100 } satisfies AudioAnalysisResponse)
    workerScope.postMessage({ type: 'result', result } satisfies AudioAnalysisResponse)
  } catch (error) {
    workerScope.postMessage({
      type: 'error',
      error: error instanceof Error ? error.message : 'Audio analysis failed.',
    } satisfies AudioAnalysisResponse)
  }
}
