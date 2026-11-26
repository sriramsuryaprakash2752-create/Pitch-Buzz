import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildPayload, crc32, parseNotes, preferredSargamSyllables, validateSong } from '../src/music.ts'
import { buildPlaybackPlan, midiFrequency } from '../src/audioPreview.ts'
import { calculateNoteDurations, frequencyToNote, monoResample, suggestKeyScales, yinPitch } from '../src/audioAnalysis.ts'

function song(overrides = {}) {
  return {
    id: 'test-song',
    title: 'Test song',
    key: 'C',
    oct: 4,
    scale: 'Major',
    wave: 'sine',
    bpm: 90,
    showOnDevice: true,
    displayMode: 'note',
    sargamSpelling: 'Re-Dha',
    notes: 'C4:1 D4:1 E4:2 R:1',
    source: 'manual',
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  }
}

describe('parseNotes', () => {
  it('parses western notes, sharps, flats, rests, and durations', () => {
    const result = parseNotes('C4:1 D4:1 E4:2 R:1 F#3:1 Bb3:1', 'C', 4, 'Chromatic')
    assert.deepEqual(result.notes.map(note => [note.name, note.beats, note.rest]), [
      ['C4', 1, false], ['D4', 1, false], ['E4', 2, false], ['R', 1, true], ['F#3', 1, false], ['A#3', 1, false],
    ])
    assert.deepEqual(result.outsideScale, [])
  })

  it('converts Re/Ri, Dha/Da, octave marks, and Sargam accidentals', () => {
    const result = parseNotes("Sa:1 Re:1 Ri:1 Dha:1 Da:1 Sa':1 Sa.:1 Ma#:1 Reb:1", 'C', 4, 'Chromatic')
    assert.deepEqual(result.notes.map(note => note.name), ['C4', 'D4', 'D4', 'A4', 'A4', 'C5', 'C3', 'F#4', 'C#4'])
    assert.deepEqual(preferredSargamSyllables('Re-Dha'), ['Sa', 'Re', 'Ga', 'Ma', 'Pa', 'Dha', 'Ni'])
    assert.deepEqual(preferredSargamSyllables('Ri-Da'), ['Sa', 'Ri', 'Ga', 'Ma', 'Pa', 'Da', 'Ni'])
  })

  it('accepts C1 through C8 and beat boundaries', () => {
    const result = parseNotes('C1:0.125 C8:16', 'C', 4, 'Chromatic')
    assert.deepEqual(result.notes.map(note => [note.name, note.beats]), [['C1', 0.125], ['C8', 16]])
  })

  it('names unreadable notes and rejects out-of-range pitches or durations', () => {
    assert.throws(() => parseNotes('Q4:1', 'C', 4, 'Major'), /Q4:1/)
    assert.throws(() => parseNotes('B8:1', 'C', 4, 'Major'), /B8:1.*C1–C8/)
    assert.throws(() => parseNotes('C4:0.1', 'C', 4, 'Major'), /C4:0.1.*0.125–16/)
    assert.throws(() => parseNotes('C4:16.1', 'C', 4, 'Major'), /C4:16.1.*0.125–16/)
  })

  it('warns for notes outside the selected scale', () => {
    const result = parseNotes('C4:1 F#4:1', 'C', 4, 'Major')
    assert.deepEqual(result.outsideScale, ['F#4:1'])
  })
})

describe('song validation and payload conversion', () => {
  it('rejects invalid metadata and invalid note text', () => {
    const issues = validateSong(song({ title: '', bpm: 241, notes: 'H4:1' }))
    assert.ok(issues.some(issue => issue.includes('title')))
    assert.ok(issues.some(issue => issue.includes('Tempo')))
    assert.ok(issues.some(issue => issue.includes('H4:1')))
  })

  it('converts Sargam to note names in the device payload', () => {
    const { payload, bytes } = buildPayload([song({ notes: 'Ri:1 Da:2 R:1' })])
    assert.deepEqual(JSON.parse(payload), {
      v: 1,
      songs: [{ t: 'Test song', k: 'C4', s: 'major', w: 'sine', b: 90, n: 'D4:1 A4:2 R:1' }],
    })
    assert.equal(bytes.length, new TextEncoder().encode(payload).length)
  })

  it('uses the standard CRC32 checksum', () => {
    assert.equal(crc32(new TextEncoder().encode('123456789')).toString(16), 'cbf43926')
  })
})

describe('audio preview timing', () => {
  it('positions notes and rests using the selected tempo', () => {
    const parsed = parseNotes('C4:1 R:0.5 D4:2', 'C', 4, 'Major')
    const plan = buildPlaybackPlan(parsed.notes, 120)
    assert.equal(plan.beatSeconds, 0.5)
    assert.equal(plan.totalBeats, 3.5)
    assert.deepEqual(plan.events.map(event => [event.index, event.startBeat, event.note.rest]), [
      [0, 0, false], [1, 1, true], [2, 1.5, false],
    ])
  })

  it('rejects invalid tempo and converts MIDI pitch to frequency', () => {
    assert.throws(() => buildPlaybackPlan(parseNotes('C4:1', 'C', 4, 'Major').notes, 0), /30 to 240 BPM/)
    assert.equal(midiFrequency(69), 440)
  })
})

describe('audio-to-notes analysis', () => {
  it('detects an A4 sine wave with YIN and rejects silence', () => {
    const sampleRate = 16_000
    for (const expected of [82.41, 110, 440, 880]) {
      const frame = Float32Array.from({ length: 1024 }, (_, index) => Math.sin(2 * Math.PI * expected * index / sampleRate))
      const frequency = yinPitch(frame, sampleRate)
      assert.ok(frequency !== null && Math.abs(frequency - expected) < 3, `${expected} Hz was not detected accurately`)
    }
    assert.equal(yinPitch(new Float32Array(1024), sampleRate), null)
  })

  it('converts frequency to the nearest musical note', () => {
    assert.deepEqual(frequencyToNote(440), { name: 'A4', midi: 69 })
    assert.deepEqual(frequencyToNote(261.6256), { name: 'C4', midi: 60 })
    assert.equal(frequencyToNote(0), null)
  })

  it('merges frames, removes short notes as rests, and rounds durations to quarter beats', () => {
    const events = calculateNoteDurations([60, 60, 60, 61, null, 62, 62, 62, 62], 90)
    assert.deepEqual(events.map(event => [event.midi, event.beats]), [[60, 0.25], [null, 0.25], [62, 0.25]])
  })

  it('averages channels and resamples a selected range to 16 kHz', () => {
    const left = new Float32Array(3200).fill(0.5)
    const right = new Float32Array(3200).fill(-0.5)
    const mono = monoResample([left, right], 32_000, 0, 0.1)
    assert.equal(mono.length, 1600)
    assert.ok(mono.every(sample => sample === 0))
  })

  it('suggests a pentatonic scale for a pentatonic pitch distribution', () => {
    const events = [60, 62, 64, 67, 69].map(midi => ({ midi, durationSeconds: 1, beats: 1 }))
    const suggestions = suggestKeyScales(events)
    assert.equal(suggestions[0].key, 'C')
    assert.equal(suggestions[0].scale, 'Major pentatonic')
  })
})
