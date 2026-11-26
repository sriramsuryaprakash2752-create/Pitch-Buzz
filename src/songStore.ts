import type { Song } from './types'

const STORAGE_KEY = 'pitchbuzz-songs-v1'

function exampleSongs(): Song[] {
  const now = Date.now()
  return [
    createSong({
      id: 'example-twinkle',
      title: 'Twinkle Twinkle Little Star',
      key: 'C',
      oct: 4,
      scale: 'Major',
      bpm: 90,
      notes: 'C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2 F4:1 F4:1 E4:1 E4:1 D4:1 D4:1 C4:2',
      source: 'example',
      createdAt: now,
      updatedAt: now,
    }),
    createSong({
      id: 'example-ode',
      title: 'Ode to Joy (theme)',
      key: 'C',
      oct: 4,
      scale: 'Major',
      bpm: 108,
      notes: 'E4:1 E4:1 F4:1 G4:1 G4:1 F4:1 E4:1 D4:1 C4:1 C4:1 D4:1 E4:1 E4:1.5 D4:0.5 D4:2',
      source: 'example',
      createdAt: now,
      updatedAt: now,
    }),
    createSong({
      id: 'example-sargam',
      title: 'Sargam practice',
      key: 'C',
      oct: 4,
      scale: 'Major',
      bpm: 72,
      notes: 'Sa:1 Re:1 Ga:1 Ma:1 Pa:1 Dha:1 Ni:1 Sa\':2 Sa.:1 Ni:1 Dha:1 Pa:1 Ma:1 Ga:1 Re:1 Sa:2',
      source: 'example',
      createdAt: now,
      updatedAt: now,
    }),
  ]
}

export async function listSongs(): Promise<Song[]> {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      const songs = JSON.parse(stored) as Partial<Song>[]
      if (!Array.isArray(songs)) throw new Error('Stored song library is not a list.')
      return songs.map(song => ({
        ...createSong(),
        ...song,
        showOnDevice: song.showOnDevice ?? true,
        displayMode: song.displayMode ?? 'note',
        sargamSpelling: song.sargamSpelling ?? 'Re-Dha',
      }))
    }
    const examples = exampleSongs()
    localStorage.setItem(STORAGE_KEY, JSON.stringify(examples))
    return examples
  } catch (error) {
    console.error('Could not load songs from local storage.', error)
    throw new Error('Your song library could not be loaded from this browser.')
  }
}

export async function saveSong(song: Song): Promise<void> {
  try {
    const songs = await listSongs()
    const updated = songs.some(item => item.id === song.id)
      ? songs.map(item => item.id === song.id ? song : item)
      : [song, ...songs]
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
  } catch (error) {
    console.error('Could not save the song to local storage.', error)
    throw new Error('Your song could not be saved. Check the browser storage settings.')
  }
}

export async function saveSongs(songs: Song[]): Promise<void> {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(songs))
  } catch (error) {
    console.error('Could not save the song library to local storage.', error)
    throw new Error('The song library could not be saved. Check the browser storage settings.')
  }
}

export async function deleteSong(id: string): Promise<void> {
  try {
    const songs = await listSongs()
    localStorage.setItem(STORAGE_KEY, JSON.stringify(songs.filter(song => song.id !== id)))
  } catch (error) {
    console.error('Could not delete the song from local storage.', error)
    throw new Error('The song could not be deleted from this browser.')
  }
}

export function createSong(overrides: Partial<Song> = {}): Song {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    title: 'Untitled song',
    key: 'C',
    oct: 4,
    scale: 'Major',
    wave: 'sine',
    bpm: 90,
    showOnDevice: true,
    displayMode: 'note',
    sargamSpelling: 'Re-Dha',
    notes: '',
    source: 'manual',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}
