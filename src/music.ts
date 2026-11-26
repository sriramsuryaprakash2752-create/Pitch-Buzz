import type { Scale, SargamSpelling, Song } from './types'

export interface ParsedNote {
  midi: number
  name: string
  beats: number
  rest: boolean
}

export interface NoteAnalysis {
  notes: ParsedNote[]
  outsideScale: string[]
}

const chromaticNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const naturalPitches: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const sargamSteps = [0, 2, 4, 5, 7, 9, 11]
const sargamNames: Record<string, number> = { Sa: 0, Re: 1, Ri: 1, Ga: 2, Ma: 3, Pa: 4, Dha: 5, Da: 5, Ni: 6 }
const reDhaSyllables = ['Sa', 'Re', 'Ga', 'Ma', 'Pa', 'Dha', 'Ni']

export function preferredSargamSyllables(spelling: SargamSpelling): string[] {
  return spelling === 'Ri-Da' ? ['Sa', 'Ri', 'Ga', 'Ma', 'Pa', 'Da', 'Ni'] : reDhaSyllables
}

export const scaleIntervals: Record<Scale, number[]> = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  'Natural minor': [0, 2, 3, 5, 7, 8, 10],
  'Major pentatonic': [0, 2, 4, 7, 9],
  'Minor pentatonic': [0, 3, 5, 7, 10],
  Chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
}

function pitchClass(name: string): number {
  const letter = name[0]
  const accidental = name[1]
  return (naturalPitches[letter] + (accidental === '#' ? 1 : accidental === 'b' ? 11 : 0)) % 12
}

function noteFromMidi(midi: number): string {
  const octave = Math.floor(midi / 12) - 1
  return `${chromaticNames[midi % 12]}${octave}`
}

function noteMidi(note: string, octave: number): number {
  return (octave + 1) * 12 + pitchClass(note)
}

function parseBeat(value: string, token: string): number {
  const beats = Number(value)
  if (!Number.isFinite(beats) || beats < 0.125 || beats > 16) {
    throw new Error(`“${token}” has a duration outside 0.125–16 beats.`)
  }
  return beats
}

export function parseNotes(text: string, key: string, octave: number, scale: Scale): NoteAnalysis {
  if (!/^[A-G][#b]?$/.test(key) || !Number.isInteger(octave) || octave < 1 || octave > 8) {
    throw new Error('Key must be a note from C to B with an octave from 1 to 8.')
  }
  const tokens = text.trim() ? text.trim().split(/\s+/) : []
  const tonic = noteMidi(key, octave)
  if (tonic < 24 || tonic > 108) throw new Error('Key must be within the allowed C1–C8 range.')
  const allowedPitches = new Set(scaleIntervals[scale].map(interval => (tonic + interval) % 12))
  const notes: ParsedNote[] = []
  const outsideScale: string[] = []

  for (const token of tokens) {
    const [pitchToken, durationToken, extra] = token.split(':')
    if (!durationToken || extra !== undefined) throw new Error(`Cannot read note “${token}”. Use note:beats, such as C4:1.`)
    const beats = parseBeat(durationToken, token)
    if (pitchToken === 'R') {
      notes.push({ midi: tonic, name: 'R', beats, rest: true })
      continue
    }

    let midi: number
    const western = /^([A-G])([#b]?)([1-8])$/.exec(pitchToken)
    const sargam = /^(b|#)?(Sa|Re|Ri|Ga|Ma|Pa|Dha|Da|Ni)(b|#)?(['.]*)$/.exec(pitchToken)

    if (western) {
      const [, letter, accidental, octaveText] = western
      midi = noteMidi(`${letter}${accidental}`, Number(octaveText))
    } else if (sargam) {
      const [, prefix = '', syllable, suffix = '', octaveMarks] = sargam
      if (prefix && suffix) throw new Error(`Cannot read note “${token}”. Use only one Sargam accidental.`)
      const accidental = prefix || suffix
      const degree = sargamNames[syllable]
      const octaveShift = [...octaveMarks].reduce((shift, mark) => shift + (mark === "'" ? 12 : -12), 0)
      midi = tonic + sargamSteps[degree] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0) + octaveShift
    } else {
      throw new Error(`Cannot read note “${token}”. Use C4:1, Sa:1, or R:1 notation.`)
    }

    if (midi < 24 || midi > 108) throw new Error(`Note “${token}” is outside the allowed C1–C8 range.`)
    const name = noteFromMidi(midi)
    notes.push({ midi, name, beats, rest: false })
    if (!allowedPitches.has(midi % 12)) outsideScale.push(token)
  }

  return { notes, outsideScale: [...new Set(outsideScale)] }
}

export function validateSong(song: Song): string[] {
  const issues: string[] = []
  if (!song.title.trim()) issues.push('A title is required.')
  if (song.title.length > 40) issues.push('Title must be 40 characters or fewer.')
  if (!Number.isInteger(song.bpm) || song.bpm < 30 || song.bpm > 240) issues.push('Tempo must be a whole number from 30 to 240 BPM.')
  if (!Number.isInteger(song.oct) || song.oct < 1 || song.oct > 8) issues.push('Key octave must be from 1 to 8.')
  try {
    parseNotes(song.notes, song.key, song.oct, song.scale)
  } catch (error) {
    issues.push(error instanceof Error ? error.message : 'Notes could not be read.')
  }
  return issues
}

function makePayload(songs: Song[]): string {
  const payloadSongs = songs.map(song => {
    const issues = validateSong(song)
    if (issues.length) throw new Error(`${song.title || 'Untitled song'}: ${issues.join(' ')}`)
    const parsed = parseNotes(song.notes, song.key, song.oct, song.scale)
    return {
      t: song.title.slice(0, 40),
      k: `${song.key}${song.oct}`,
      s: ({ Major: 'major', 'Natural minor': 'minor', 'Major pentatonic': 'majpent', 'Minor pentatonic': 'minpent', Chromatic: 'chromatic' } as const)[song.scale],
      w: song.wave,
      b: song.bpm,
      n: parsed.notes.map(note => `${note.rest ? 'R' : note.name}:${note.beats}`).join(' '),
    }
  })

  return JSON.stringify({ v: 1, songs: payloadSongs })
}

export function estimatePayloadSize(songs: Song[]): number {
  return new TextEncoder().encode(makePayload(songs)).length
}

export function buildPayload(songs: Song[]): { payload: string; bytes: Uint8Array } {
  if (songs.length > 20) throw new Error(`Select no more than 20 songs (you selected ${songs.length}).`)
  if (!songs.length) throw new Error('Select at least one song to send.')
  const payload = makePayload(songs)
  const bytes = new TextEncoder().encode(payload)
  if (bytes.length > 8192) throw new Error(`Payload is ${bytes.length} bytes; the device limit is 8192 bytes.`)
  return { payload, bytes }
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}
