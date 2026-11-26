import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import { motion } from 'motion/react'
import { AlertCircle, Bluetooth, Check, CheckCircle2, ChevronLeft, Copy, Download, Library, LoaderCircle, Music2, Pencil, Play, Plus, Radio, Smartphone, SquarePen, Trash2, Upload, WifiOff, X } from 'lucide-react'
import './App.css'
import { connectPitchBuzz, DemoTransport, encodeHeader } from './bluetooth'
import type { DeviceTransport } from './bluetooth'
import type { AudioAnalysisResponse, AudioAnalysisResult, KeyScaleSuggestion } from './audioAnalysis'
import { buildPlaybackPlan, schedulePreviewAudio } from './audioPreview'
import type { PlaybackPlan } from './audioPreview'
import { buildPayload, crc32, estimatePayloadSize, parseNotes, preferredSargamSyllables, validateSong } from './music'
import { createSong, deleteSong, listSongs, saveSong, saveSongs } from './songStore'
import type { Scale, Song, Waveform } from './types'

type Screen = 'Connect' | 'Library' | 'Editor' | 'Preview' | 'Import' | 'Device'

const navItems = [
  { label: 'Connect' as Screen, icon: Bluetooth },
  { label: 'Library' as Screen, icon: Library },
  { label: 'Editor' as Screen, icon: SquarePen },
  { label: 'Preview' as Screen, icon: Play },
  { label: 'Import' as Screen, icon: Upload },
  { label: 'Device' as Screen, icon: Smartphone },
]

const scaleOptions: Scale[] = ['Major', 'Natural minor', 'Major pentatonic', 'Minor pentatonic', 'Chromatic']
const waveOptions: Waveform[] = ['sine', 'triangle', 'square', 'sawtooth']
const keys = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

function PageHeader({ eyebrow, title, action, onAction }: { eyebrow: string; title: string; action?: string; onAction?: () => void }) {
  return <header className="page-header"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1></div>{action && <button className="secondary-button" onClick={onAction}>{action}</button>}</header>
}

function Card({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{title && <h2>{title}</h2>}{children}</section>
}

function Notice({ children, warning = false }: { children: ReactNode; warning?: boolean }) {
  return <div className={`notice ${warning ? 'warning' : ''}`} role={warning ? 'alert' : 'status'}><AlertCircle size={18} /><div>{children}</div></div>
}

interface ConnectProps {
  connection: 'notConnected' | 'connecting' | 'connected' | 'disconnected'
  deviceName: string
  demo: boolean
  error: string
  onConnect: () => void
  onDemo: () => void
  onDisconnect: () => void
}

function ConnectScreen({ connection, deviceName, demo, error, onConnect, onDemo, onDisconnect }: ConnectProps) {
  const unsupported = typeof navigator !== 'undefined' && !('bluetooth' in navigator || (navigator as Navigator & { bluetooth?: unknown }).bluetooth)
  const statusText = connection === 'connecting' ? 'Connecting…'
    : connection === 'connected' ? `Connected · ${deviceName}`
      : connection === 'disconnected' ? 'Disconnected' : 'Not connected'
  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
    <PageHeader eyebrow="Hardware" title="Connect" />
    {unsupported && <Notice warning><strong>Web Bluetooth is not available in this browser.</strong><p>Safari and iPhone do not support Web Bluetooth. Try Chrome on Android or desktop, or use the demo device.</p></Notice>}
    {error && <Notice warning>{error}</Notice>}
    <div className="connect-grid">
      <Card className="connection-card">
        <div className={`device-orb ${connection === 'connected' ? 'connected' : ''}`}><Bluetooth size={34} /></div>
        <div className="status-pill"><span className={connection === 'connected' ? 'dot active' : connection === 'connecting' ? 'dot connecting' : 'dot'} />{statusText}{demo && connection === 'connected' && <span className="demo-badge">DEMO</span>}</div>
        <h2>PitchBuzz Lite</h2><p>Connect your music-learning device to send songs and follow along on its screen.</p>
        {connection === 'connected'
          ? <button className="secondary-button" onClick={onDisconnect}>Disconnect device</button>
          : <button className="primary-button connect-button" onClick={onConnect} disabled={connection === 'connecting' || unsupported}><Bluetooth size={18} />{connection === 'connecting' ? 'Connecting…' : 'Connect to PitchBuzz'}</button>}
        <button className="text-button" onClick={onDemo}>{demo && connection === 'connected' ? 'Reconnect demo device' : 'Use demo device'}</button>
      </Card>
      <Card title="Connection details">
        <div className="device-row"><span>Status</span><strong>{connection === 'connected' ? 'Ready to send' : connection === 'connecting' ? 'Searching nearby' : connection === 'disconnected' ? 'Connection lost' : 'Waiting to connect'}</strong></div>
        <div className="device-row"><span>Device name</span><strong>{connection === 'connected' ? deviceName : 'PitchBuzz Lite'}</strong></div>
        <div className="device-row"><span>Bluetooth</span><strong>{unsupported ? 'Unavailable here' : 'Web Bluetooth'}</strong></div>
        <div className="demo-note"><WifiOff size={17} />Demo mode follows the same transfer protocol without hardware.</div>
      </Card>
    </div>
  </motion.div>
}

interface LibraryProps {
  songs: Song[]
  selected: Set<string>
  onSelect: (id: string, checked: boolean) => void
  onNew: () => void
  onEdit: (song: Song) => void
  onDuplicate: (song: Song) => void
  onDelete: (song: Song) => void
  onPreview: (song: Song) => void
}

function LibraryScreen({ songs, selected, onSelect, onNew, onEdit, onDuplicate, onDelete, onPreview }: LibraryProps) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'title' | 'recent'>('recent')
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const visible = songs
    .filter(song => song.title.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title) : b.updatedAt - a.updatedAt)
  const countNotes = (song: Song) => song.notes.trim() ? song.notes.trim().split(/\s+/).length : 0
  const confirmDelete = async (song: Song) => {
    await onDelete(song)
    setPendingDelete(null)
  }
  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
    <PageHeader eyebrow="Your music" title="Song Library" action="+ Add song" onAction={onNew} />
    <div className="library-toolbar">
      <input aria-label="Search songs" placeholder="Search songs…" value={query} onChange={event => setQuery(event.target.value)} />
      <select aria-label="Sort songs" value={sort} onChange={event => setSort(event.target.value as 'title' | 'recent')}><option value="recent">Recently updated</option><option value="title">Title</option></select>
      <button className="primary-button" onClick={onNew}><Plus size={18} />Add song</button>
    </div>
    {visible.length === 0 ? <Card className="empty-card"><div className="empty-icon"><Library size={28} /></div><h2>{songs.length ? 'No matching songs' : 'No songs yet'}</h2><p>{songs.length ? 'Try another search.' : 'Create a song or import a JSON or text file to get started.'}</p>{!songs.length && <button className="primary-button" onClick={onNew}>Create a song</button>}</Card> :
      <div className="song-grid">{visible.map(song => <article className={`song-row ${pendingDelete === song.id ? 'confirming' : ''}`} key={song.id}>
        <label className="song-check"><input type="checkbox" checked={selected.has(song.id)} onChange={event => onSelect(song.id, event.target.checked)} aria-label={`Select ${song.title} for sending`} /></label>
        <button className="song-main" onClick={() => onPreview(song)}><span className="song-key">{song.key}{song.oct}</span><div><strong>{song.title}{song.source === 'example' && <span className="example-tag">Example</span>}{song.source === 'detected' && <span className="detected-badge">Detected – please check</span>}{!song.showOnDevice && <span className="hidden-device-tag">Hidden on device</span>}</strong><p>{song.scale} · {song.bpm} BPM · {countNotes(song)} notes</p></div></button>
        {pendingDelete === song.id
          ? <div className="delete-confirm"><span>Delete this song?</span><button className="danger-button" onClick={() => void confirmDelete(song)}>Delete</button><button className="icon-button" aria-label="Cancel delete" onClick={() => setPendingDelete(null)}><X size={17} /></button></div>
          : <div className="song-actions"><button aria-label={`Edit ${song.title}`} onClick={() => onEdit(song)}><Pencil size={17} /></button><button aria-label={`Duplicate ${song.title}`} onClick={() => onDuplicate(song)}><Copy size={17} /></button><button className="danger" aria-label={`Delete ${song.title}`} onClick={() => setPendingDelete(song.id)}><Trash2 size={17} /></button></div>}
      </article>)}</div>}
  </motion.div>
}

interface EditorProps {
  song: Song
  saveError: string
  onChange: (song: Song) => void
  onSave: () => void
  onBack: () => void
}

function EditorScreen({ song, saveError, onChange, onSave, onBack }: EditorProps) {
  const [sharp, setSharp] = useState(false)
  const [noteOctave, setNoteOctave] = useState(4)
  const [duration, setDuration] = useState('1')
  const update = <K extends keyof Song>(key: K, value: Song[K]) => onChange({ ...song, [key]: value, updatedAt: Date.now() })
  const analysis = useMemo(() => {
    try { return { result: parseNotes(song.notes, song.key, song.oct, song.scale), error: '' } }
    catch (error) { return { result: null, error: error instanceof Error ? error.message : 'Notes could not be read.' } }
  }, [song.notes, song.key, song.oct, song.scale])
  const append = (value: string) => update('notes', `${song.notes.trim()}${song.notes.trim() ? ' ' : ''}${value}`)
  const addNote = (note: string) => append(`${note}${sharp ? '#' : ''}${noteOctave}:${duration}`)
  const backspace = () => update('notes', song.notes.trimEnd().replace(/\s+\S+$/, ''))
  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
    <PageHeader eyebrow="Compose" title={song.id ? 'Song Editor' : 'Song Editor'} action="Save song" onAction={onSave} />
    <button className="back-link" onClick={onBack}><ChevronLeft size={17} />Back to library</button>
    {saveError && <Notice warning>{saveError}</Notice>}
    <div className="editor-grid">
      <Card title="Song details">
        <label>Title<input maxLength={40} value={song.title} onChange={event => update('title', event.target.value)} placeholder="Give your song a name" /><small>{song.title.length}/40 characters</small></label>
        <div className="field-grid">
          <label>Key note<select value={song.key} onChange={event => update('key', event.target.value)}>{keys.map(key => <option key={key} value={key}>{key}</option>)}</select></label>
          <label>Octave<select value={song.oct} onChange={event => update('oct', Number(event.target.value))}>{[1, 2, 3, 4, 5, 6, 7, 8].map(oct => <option key={oct}>{oct}</option>)}</select></label>
          <label>Scale<select value={song.scale} onChange={event => update('scale', event.target.value as Scale)}>{scaleOptions.map(scale => <option key={scale}>{scale}</option>)}</select></label>
          <label>Tempo (BPM)<input type="number" min={30} max={240} step={1} value={song.bpm} onChange={event => update('bpm', Number(event.target.value))} /></label>
          <label>Tone<select value={song.wave} onChange={event => update('wave', event.target.value as Waveform)}>{waveOptions.map(wave => <option key={wave} value={wave}>{wave[0].toUpperCase() + wave.slice(1)}</option>)}</select></label>
          <label>Device display<select value={song.displayMode} onChange={event => update('displayMode', event.target.value as Song['displayMode'])}><option value="note">Note names</option><option value="sargam">Sargam</option><option value="both">Notes + Sargam</option></select></label>
          <label>Sargam spelling<select value={song.sargamSpelling} onChange={event => update('sargamSpelling', event.target.value as Song['sargamSpelling'])}><option value="Re-Dha">Re / Dha</option><option value="Ri-Da">Ri / Da</option></select></label>
        </div>
        <label className="device-toggle-field"><input type="checkbox" checked={song.showOnDevice} onChange={event => update('showOnDevice', event.target.checked)} /><span><strong>Show on device</strong><small>When off, this song stays in your library but is excluded from transfers.</small></span></label>
      </Card>
      <Card title="Notes">
        <textarea className="notes-area" aria-label="Song notes" value={song.notes} onChange={event => update('notes', event.target.value)} placeholder="C4:1 D4:1 E4:2 R:1 — or — Sa:1 Re:1 Ga:2" />
        <p className="note-hint">Sargam spelling preference: {preferredSargamSyllables(song.sargamSpelling).join(' ')}. Both spellings are accepted.</p>
        <div className="note-tools">
          <div className="tool-row"><span>Note</span><div className="note-buttons">{['C', 'D', 'E', 'F', 'G', 'A', 'B'].map(note => <button key={note} onClick={() => addNote(note)}>{note}</button>)}</div></div>
          <div className="tool-row tool-selects"><label>Accidental<button className={`toggle-button ${sharp ? 'selected' : ''}`} onClick={() => setSharp(value => !value)} aria-pressed={sharp}>♯ {sharp ? 'On' : 'Off'}</button></label><label>Octave<select value={noteOctave} onChange={event => setNoteOctave(Number(event.target.value))}>{[1, 2, 3, 4, 5, 6, 7, 8].map(oct => <option key={oct}>{oct}</option>)}</select></label><label>Beats<select value={duration} onChange={event => setDuration(event.target.value)}>{['0.125', '0.25', '0.5', '1', '1.5', '2', '4', '8', '16'].map(beats => <option key={beats}>{beats}</option>)}</select></label></div>
          <div className="note-actions"><button className="secondary-button" onClick={() => append(`R:${duration}`)}>Rest</button><button className="secondary-button" onClick={backspace}>Backspace</button></div>
        </div>
        {analysis.error ? <Notice warning>{analysis.error}</Notice> : analysis.result?.outsideScale.length ? <Notice warning>Outside {song.scale}: {analysis.result.outsideScale.join(', ')}</Notice> : <div className="inline-success"><CheckCircle2 size={17} />Notes look good for {song.scale}.</div>}
        {validateSong(song).filter(issue => issue !== analysis.error && !issue.startsWith('Note “')).map(issue => <Notice key={issue} warning>{issue}</Notice>)}
        <button className="primary-button editor-save" onClick={onSave}>Save song</button>
      </Card>
    </div>
  </motion.div>
}

interface PreviewProps {
  song: Song | null
  songs: Song[]
  onChoose: (song: Song) => void
}

function PreviewScreen({ song, songs, onChoose }: PreviewProps) {
  const [drone, setDrone] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [paused, setPaused] = useState(false)
  const [currentNoteIndex, setCurrentNoteIndex] = useState(-1)
  const [elapsedBeats, setElapsedBeats] = useState(0)
  const [audioError, setAudioError] = useState('')
  const audioRef = useRef<AudioContext | null>(null)
  const sourcesRef = useRef<OscillatorNode[]>([])
  const playbackTimerRef = useRef<number | null>(null)
  const playbackPlanRef = useRef<PlaybackPlan | null>(null)
  const playbackStartRef = useRef(0)
  const previousSongIdRef = useRef(song?.id)
  const analysis = useMemo(() => {
    if (!song) return null
    try { return { parsed: parseNotes(song.notes, song.key, song.oct, song.scale), error: '' } }
    catch (error) { return { parsed: null, error: error instanceof Error ? error.message : 'Notes could not be read.' } }
  }, [song])
  const planResult = useMemo((): { plan: PlaybackPlan | null; error: string } => {
    if (!analysis?.parsed?.notes.length || !song) return { plan: null, error: '' }
    try { return { plan: buildPlaybackPlan(analysis.parsed.notes, song.bpm), error: '' } }
    catch (error) { return { plan: null, error: error instanceof Error ? error.message : 'Preview timing could not be calculated.' } }
  }, [analysis, song])

  const stop = () => {
    if (playbackTimerRef.current !== null) window.clearInterval(playbackTimerRef.current)
    playbackTimerRef.current = null
    sourcesRef.current.forEach(source => { try { source.stop() } catch { /* Already stopped. */ } })
    sourcesRef.current = []
    const context = audioRef.current
    audioRef.current = null
    if (context && context.state !== 'closed') void context.close()
    playbackPlanRef.current = null
    setPlaying(false)
    setPaused(false)
    setCurrentNoteIndex(-1)
    setElapsedBeats(0)
  }

  const startProgressTimer = (context: AudioContext, plan: PlaybackPlan, startTime: number) => {
    if (playbackTimerRef.current !== null) window.clearInterval(playbackTimerRef.current)
    const updateProgress = () => {
      const elapsedSeconds = context.currentTime - startTime
      const beat = Math.max(0, elapsedSeconds / plan.beatSeconds)
      if (beat >= plan.totalBeats) { stop(); return }
      setElapsedBeats(beat)
      const event = plan.events.find(item => beat >= item.startBeat && beat < item.startBeat + item.note.beats)
      setCurrentNoteIndex(event?.index ?? -1)
    }
    updateProgress()
    playbackTimerRef.current = window.setInterval(updateProgress, 16)
  }

  const play = async () => {
    if (!song || !planResult.plan) return
    stop()
    try {
      const context = new AudioContext()
      audioRef.current = context
      const start = context.currentTime + 0.06
      const tonicMidi = (song.oct + 1) * 12 + keys.indexOf(song.key)
      const sources = schedulePreviewAudio(context, planResult.plan, song.wave, start, drone ? tonicMidi : undefined)
      sourcesRef.current = sources
      playbackPlanRef.current = planResult.plan
      playbackStartRef.current = start
      await context.resume()
      if (audioRef.current !== context) return
      setPlaying(true)
      setPaused(false)
      startProgressTimer(context, planResult.plan, start)
      setAudioError('')
    } catch (error) {
      stop()
      setAudioError(error instanceof Error ? error.message : 'Audio preview could not start.')
    }
  }

  const pause = async () => {
    const context = audioRef.current
    if (!context) return
    if (playbackTimerRef.current !== null) window.clearInterval(playbackTimerRef.current)
    playbackTimerRef.current = null
    try {
      await context.suspend()
      if (audioRef.current === context) {
        setPlaying(false)
        setPaused(true)
      }
    } catch (error) {
      setAudioError(error instanceof Error ? error.message : 'Preview could not be paused.')
    }
  }

  const resume = async () => {
    const context = audioRef.current
    const plan = playbackPlanRef.current
    if (!context || !plan) return
    try {
      await context.resume()
      if (audioRef.current !== context) return
      setPlaying(true)
      setPaused(false)
      startProgressTimer(context, plan, playbackStartRef.current)
    } catch (error) {
      setAudioError(error instanceof Error ? error.message : 'Preview could not be resumed.')
    }
  }

  useEffect(() => {
    if (previousSongIdRef.current !== song?.id) {
      stop()
      previousSongIdRef.current = song?.id
    }
  }, [song?.id])
  useEffect(() => () => {
    if (playbackTimerRef.current !== null) window.clearInterval(playbackTimerRef.current)
    sourcesRef.current.forEach(source => { try { source.stop() } catch { /* Already stopped. */ } })
    if (audioRef.current && audioRef.current.state !== 'closed') void audioRef.current.close()
  }, [])

  const allNotes = analysis?.parsed?.notes ?? []
  const parsedNotes = allNotes.filter(note => !note.rest)
  const keyMidi = song ? (song.oct + 1) * 12 + keys.indexOf(song.key) : 60
  const pitches = [...parsedNotes.map(note => note.midi), keyMidi]
  const minMidi = pitches.length ? Math.min(...pitches) - 2 : 48
  const maxMidi = pitches.length ? Math.max(...pitches) + 2 : 72
  const range = Math.max(12, maxMidi - minMidi)
  const plan = planResult.plan
  const totalBeats = allNotes.reduce((sum, note) => sum + note.beats, 0) || 1
  const positionedNotes = allNotes.reduce<Array<{ note: typeof allNotes[number]; startBeat: number; index: number }>>((events, note, index) => {
    const startBeat = events.length ? events[events.length - 1].startBeat + events[events.length - 1].note.beats : 0
    events.push({ note, startBeat, index })
    return events
  }, [])
  const activeEvent = plan?.events.find(event => event.index === currentNoteIndex)
  const progress = plan ? Math.min(100, elapsedBeats / plan.totalBeats * 100) : 0
  const yForMidi = (midi: number) => 286 - ((midi - minMidi) / range) * 270

  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
    <PageHeader eyebrow="Listen" title="Preview" />
    <div className="preview-toolbar"><label>Song<select value={song?.id ?? ''} onChange={event => { const selectedSong = songs.find(item => item.id === event.target.value); if (selectedSong) onChoose(selectedSong) }}><option value="" disabled>Choose a song</option>{songs.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>{song && <span>{song.bpm} BPM · {song.key}{song.oct} · {song.scale}</span>}</div>
    {song && analysis?.error && <Notice warning>{analysis.error}</Notice>}
    {song && planResult.error && <Notice warning>{planResult.error}</Notice>}
    {audioError && <Notice warning>{audioError}</Notice>}
    <Card title="Piano roll"><div className="piano-roll">
      {song && analysis?.parsed?.notes.length
        ? <svg viewBox="0 0 1000 300" preserveAspectRatio="none" role="img" aria-label={`Piano roll preview of ${song.title}`}>
          {Array.from({ length: 8 }, (_, index) => <line key={`grid-${index}`} x1="0" x2="1000" y1={index * 42 + 24} y2={index * 42 + 24} className="roll-grid-line" />)}
          <line x1="0" x2="1000" y1={yForMidi(keyMidi)} y2={yForMidi(keyMidi)} className="key-line" />
          {positionedNotes.map(({ note, startBeat, index }) => {
            const x = (startBeat / totalBeats) * 1000
            const width = Math.max(3, (note.beats / totalBeats) * 1000 - 4)
            const y = yForMidi(note.midi)
            const active = (playing || paused) && currentNoteIndex === index
            return note.rest
              ? <g key={`rest-${index}`} className={active ? 'roll-rest active' : 'roll-rest'}><rect x={x + 2} y={Math.max(4, y - 9)} width={width} height="18" rx="5" /><text x={x + 7} y={y + 4}>R</text><title>Rest · {note.beats} beats</title></g>
              : <g key={`${note.name}-${index}`} className={active ? 'roll-note active' : 'roll-note'}><rect x={x + 2} y={Math.max(4, y - 7)} width={width} height="14" rx="5" /><title>{note.name} · {note.beats} beats</title></g>
          })}
          {(playing || paused) && <line x1={progress / 100 * 1000} x2={progress / 100 * 1000} y1="0" y2="300" className="playhead-line" />}
        </svg>
        : <div className="roll-empty"><Music2 size={26} /><span>{song ? 'Add valid notes in the editor to see the piano roll.' : 'Choose a song to begin previewing.'}</span></div>}
      <span className="key-line-label">Key</span>
    </div>
      <div className="preview-controls">
        <div className="preview-actions">
          <button className="primary-button" onClick={() => void play()} disabled={!plan || playing || paused}><Play size={17} />Preview sound</button>
          <button className="secondary-button" onClick={() => void (paused ? resume() : pause())} disabled={!playing && !paused}>{paused ? <Play size={16} /> : <span className="pause-icon" />} {paused ? 'Resume' : 'Pause'}</button>
          <button className="secondary-button" onClick={stop} disabled={!playing && !paused}><span className="stop-square" />Stop</button>
        </div>
        <div className="preview-status"><span>{playing ? activeEvent?.note.rest ? 'Rest' : activeEvent ? `Playing ${activeEvent.note.name}` : 'Starting…' : paused ? activeEvent?.note.rest ? 'Paused · rest' : `Paused${activeEvent ? ` · ${activeEvent.note.name}` : ''}` : 'Ready'}</span><div className="timeline"><span style={{ width: `${progress}%` }} /></div><label className="drone-toggle"><input type="checkbox" checked={drone} onChange={event => setDrone(event.target.checked)} disabled={playing || paused} />Key drone</label></div>
      </div>
    </Card>
  </motion.div>
}

interface ImportedSong {
  song: Song
  issues: string[]
}

type AudioStatus = 'idle' | 'decoding' | 'ready' | 'analyzing' | 'done' | 'error' | 'cancelled'

function AudioAnalysisCard({ onCreateSong, onPreviewSong }: { onCreateSong: (song: Song) => void; onPreviewSong: (song: Song) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [status, setStatus] = useState<AudioStatus>('idle')
  const [hasDecodedAudio, setHasDecodedAudio] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [audioDuration, setAudioDuration] = useState(0)
  const [startTime, setStartTime] = useState(0)
  const [endTime, setEndTime] = useState(60)
  const [bpm, setBpm] = useState(90)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<AudioAnalysisResult | null>(null)
  const [detectedSong, setDetectedSong] = useState<Song | null>(null)
  const [selectedSuggestion, setSelectedSuggestion] = useState(0)
  const [previewing, setPreviewing] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const audioBufferRef = useRef<AudioBuffer | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const decodeTokenRef = useRef(0)
  const previewContextRef = useRef<AudioContext | null>(null)
  const previewSourcesRef = useRef<OscillatorNode[]>([])
  const previewTimerRef = useRef<number | null>(null)

  const stopPreview = () => {
    if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current)
    previewTimerRef.current = null
    previewSourcesRef.current.forEach(source => { try { source.stop() } catch { /* Already stopped. */ } })
    previewSourcesRef.current = []
    const context = previewContextRef.current
    previewContextRef.current = null
    if (context && context.state !== 'closed') void context.close()
    setPreviewing(false)
  }

  useEffect(() => () => {
    decodeTokenRef.current += 1
    workerRef.current?.terminate()
    if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current)
    previewSourcesRef.current.forEach(source => { try { source.stop() } catch { /* Already stopped. */ } })
    if (previewContextRef.current && previewContextRef.current.state !== 'closed') void previewContextRef.current.close()
  }, [])

  const decodeFile = async (selectedFile: File) => {
    decodeTokenRef.current += 1
    workerRef.current?.terminate()
    workerRef.current = null
    audioBufferRef.current = null
    setHasDecodedAudio(false)
    setFile(null)
    setResult(null)
    setDetectedSong(null)
    setError('')
    setMessage('')
    const extension = selectedFile.name.split('.').pop()?.toLowerCase()
    if (!extension || !['mp3', 'wav', 'm4a'].includes(extension)) {
      setError('Choose an MP3, WAV, or M4A audio file.')
      setStatus('error')
      return
    }
    if (selectedFile.size > 20 * 1024 * 1024) {
      setError('Audio files must be 20 MB or smaller.')
      setStatus('error')
      return
    }

    setFile(selectedFile)
    setProgress(0)
    setStatus('decoding')
    const token = decodeTokenRef.current
    let context: AudioContext | null = null
    try {
      context = new AudioContext()
      const decoded = await context.decodeAudioData(await selectedFile.arrayBuffer())
      if (token !== decodeTokenRef.current) return
      audioBufferRef.current = decoded
      setHasDecodedAudio(true)
      setAudioDuration(decoded.duration)
      setStartTime(0)
      setEndTime(Math.min(60, decoded.duration))
      setProgress(0)
      setStatus('ready')
    } catch (caught) {
      if (token !== decodeTokenRef.current) return
      audioBufferRef.current = null
      setHasDecodedAudio(false)
      setStatus('error')
      setError(caught instanceof Error && /not supported|codec/i.test(caught.message)
        ? 'This audio codec is not supported by this browser. Try a standard MP3, WAV, or AAC M4A file.'
        : 'This file could not be decoded. It may use an unsupported codec or be damaged.')
    } finally {
      if (context && context.state !== 'closed') void context.close()
    }
  }

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (selectedFile) void decodeFile(selectedFile)
  }

  const cancel = () => {
    if (status === 'decoding') {
      decodeTokenRef.current += 1
      audioBufferRef.current = null
      setHasDecodedAudio(false)
      setFile(null)
      setStatus('cancelled')
      setMessage('File decoding cancelled.')
    } else {
      workerRef.current?.terminate()
      workerRef.current = null
      setStatus(audioBufferRef.current ? 'ready' : 'idle')
      setMessage('Analysis cancelled. You can try again.')
    }
    setResult(null)
    setDetectedSong(null)
    setProgress(0)
  }

  const clearResult = () => {
    setResult(null)
    setDetectedSong(null)
    setMessage('')
    if (audioBufferRef.current) setStatus('ready')
  }

  const analyze = () => {
    const audio = audioBufferRef.current
    if (!audio || !file) return
    if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime < 0 || endTime <= startTime || endTime > audio.duration) {
      setError('Choose a valid time range within the audio file.')
      return
    }
    if (!Number.isInteger(bpm) || bpm < 30 || bpm > 240) {
      setError('Tempo must be a whole number from 30 to 240 BPM.')
      return
    }
    setError('')
    setMessage('')
    setProgress(0)
    setResult(null)
    setDetectedSong(null)
    setStatus('analyzing')

    let worker: Worker
    try {
      worker = new Worker(new URL('./audioAnalysis.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      setStatus('error')
      setError('Web Workers are unavailable in this browser, so audio analysis cannot run.')
      return
    }
    workerRef.current = worker
    worker.onmessage = (event: MessageEvent<AudioAnalysisResponse>) => {
      if (workerRef.current !== worker) return
      const response = event.data
      if (response.type === 'progress') {
        setProgress(response.progress)
      } else if (response.type === 'error') {
        worker.terminate()
        workerRef.current = null
        setStatus('error')
        setError(response.error)
      } else {
        worker.terminate()
        workerRef.current = null
        setResult(response.result)
        setProgress(100)
        setStatus('done')
        setSelectedSuggestion(0)
        const suggestion = response.result.suggestions[0]
        setDetectedSong(createSong({
          title: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Detected audio',
          key: suggestion?.key ?? 'C',
          oct: suggestion?.octave ?? 4,
          scale: suggestion?.scale ?? 'Major',
          bpm,
          notes: response.result.notes,
          source: 'detected',
        }))
        if (!response.result.pitchedNoteCount) setMessage('No reliable pitches were detected; the result is mostly rests. Try another section or a cleaner recording.')
      }
    }
    worker.onerror = event => {
      worker.terminate()
      if (workerRef.current === worker) workerRef.current = null
      setStatus('error')
      setError(event.message || 'Audio analysis stopped unexpectedly. Try another file or range.')
    }

    const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index).slice())
    const buffers = channels.map(channel => channel.buffer)
    worker.postMessage({
      type: 'analyze',
      channels: buffers,
      sampleRate: audio.sampleRate,
      startTime,
      endTime,
      bpm,
    }, buffers)
  }

  const chooseSuggestion = (suggestion: KeyScaleSuggestion, index: number) => {
    setSelectedSuggestion(index)
    setDetectedSong(current => current ? { ...current, key: suggestion.key, oct: suggestion.octave, scale: suggestion.scale } : current)
  }

  const previewDetectedSong = async () => {
    if (!detectedSong) return
    stopPreview()
    try {
      const parsed = parseNotes(detectedSong.notes, detectedSong.key, detectedSong.oct, detectedSong.scale)
      const plan = buildPlaybackPlan(parsed.notes, detectedSong.bpm)
      const context = new AudioContext()
      previewContextRef.current = context
      const sources = schedulePreviewAudio(context, plan, detectedSong.wave, context.currentTime + 0.06)
      previewSourcesRef.current = sources
      await context.resume()
      if (previewContextRef.current !== context) return
      setPreviewing(true)
      previewTimerRef.current = window.setTimeout(() => {
        if (previewContextRef.current === context) stopPreview()
      }, plan.totalBeats * plan.beatSeconds * 1000 + 150)
    } catch (caught) {
      stopPreview()
      setError(caught instanceof Error ? caught.message : 'Preview sound could not start.')
    }
  }

  const isBusy = status === 'decoding' || status === 'analyzing'
  return <Card title="Audio to notes">
    <p className="audio-intro">Analyze an audio excerpt on this device. The default is the first 60 seconds at 90 BPM. Audio is not uploaded; decoding happens in your browser and pitch analysis runs in a Web Worker.</p>
    <div className="audio-file-picker">
      <input ref={fileInput} className="visually-hidden" type="file" accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a" onChange={handleFile} />
      <button className="secondary-button" onClick={() => fileInput.current?.click()} disabled={isBusy}><Upload size={18} />Choose MP3, WAV, or M4A</button>
      <span>{file ? `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB` : 'Up to 20 MB'}</span>
    </div>
    {error && <Notice warning>{error}</Notice>}
    {message && <Notice warning={status === 'error'}>{message}</Notice>}
    {file && status === 'decoding' && <div className="audio-progress"><span>Decoding audio…</span><div className="progress-track indeterminate" role="progressbar" aria-label="Audio decoding in progress"><span /></div></div>}
    {hasDecodedAudio && <div className="audio-controls">
      <label>Start time (seconds)<input type="number" min={0} max={audioDuration} step={0.1} value={startTime} disabled={isBusy} onChange={event => { setStartTime(Number(event.target.value)); clearResult() }} /></label>
      <label>End time (seconds)<input type="number" min={0} max={audioDuration} step={0.1} value={endTime} disabled={isBusy} onChange={event => { setEndTime(Number(event.target.value)); clearResult() }} /><small>Audio length: {audioDuration.toFixed(1)} seconds</small></label>
      <label>Tempo (BPM)<input type="number" min={30} max={240} step={1} value={bpm} disabled={isBusy} onChange={event => { setBpm(Number(event.target.value)); clearResult() }} /></label>
    </div>}
    {isBusy && status === 'analyzing' && <div className="audio-progress"><div className="progress-caption"><span>Finding pitches…</span><strong>{progress}%</strong></div><div className="progress-track" role="progressbar" aria-label="Audio analysis progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div></div>}
    <div className="audio-actions">
      <button className="primary-button" disabled={!hasDecodedAudio || isBusy} onClick={analyze}>{status === 'analyzing' ? <LoaderCircle className="spin" size={18} /> : <Music2 size={18} />}{status === 'analyzing' ? 'Analyzing…' : 'Analyze audio'}</button>
      {isBusy && <button className="secondary-button" onClick={cancel}>Cancel</button>}
    </div>
    {result && detectedSong && <div className="detected-result">
      <div className="detected-heading"><div><strong>{detectedSong.title}</strong><span>Detected – please check · {result.pitchedNoteCount} pitched notes · {result.frameCount} frames</span></div><span className="detected-badge">DETECTED</span></div>
      {result.suggestions.length > 0 && <div className="suggestion-block"><strong>Suggested key and scale</strong><div className="suggestion-list">{result.suggestions.map((suggestion, index) => <button key={`${suggestion.key}-${suggestion.scale}`} className={selectedSuggestion === index ? 'suggestion-option selected' : 'suggestion-option'} onClick={() => chooseSuggestion(suggestion, index)}><span>{suggestion.key}{suggestion.octave} · {suggestion.scale}</span><small>{suggestion.confidence}% match</small></button>)}</div></div>}
      <label className="detected-notes-label">Generated notes<textarea readOnly value={detectedSong.notes} /></label>
      <div className="audio-actions"><button className="primary-button" onClick={() => void previewDetectedSong()} disabled={previewing}>{previewing ? <LoaderCircle className="spin" size={18} /> : <Play size={18} />}Preview sound</button>{previewing && <button className="secondary-button" onClick={stopPreview}>Stop preview</button>}<button className="secondary-button" onClick={() => onPreviewSong(detectedSong)}>Open piano roll</button><button className="secondary-button" onClick={() => onCreateSong(detectedSong)}>Edit detected song</button></div>
    </div>}
  </Card>
}

function importedSong(raw: Record<string, unknown>, index: number): ImportedSong {
  const issues: string[] = []
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!title) issues.push('Missing title.')
  const rawKey = typeof raw.key === 'string' ? raw.key.trim() : ''
  const keyMatch = /^([A-G])([#b]?)([1-8])?$/.exec(rawKey)
  const keyToSharp: Record<string, string> = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' }
  let key = 'C'
  let oct = typeof raw.oct === 'number' ? raw.oct : 4
  if (keyMatch) {
    const rawPitch = `${keyMatch[1]}${keyMatch[2]}`
    key = keyToSharp[rawPitch] || rawPitch
    if (keyMatch[3]) oct = Number(keyMatch[3])
  } else issues.push('Invalid key; set to C.')
  if (!Number.isInteger(oct) || oct < 1 || oct > 8) { issues.push('Invalid key octave; set to 4.'); oct = 4 }

  const scaleMap: Record<string, Scale> = {
    major: 'Major', minor: 'Natural minor', 'natural minor': 'Natural minor',
    majpent: 'Major pentatonic', 'major pentatonic': 'Major pentatonic',
    minpent: 'Minor pentatonic', 'minor pentatonic': 'Minor pentatonic',
    chromatic: 'Chromatic',
  }
  const scale = typeof raw.scale === 'string' ? scaleMap[raw.scale.toLowerCase()] : undefined
  if (!scale) issues.push('Invalid scale; set to Major.')
  const wave = typeof raw.wave === 'string' && waveOptions.includes(raw.wave as Waveform) ? raw.wave as Waveform : 'sine'
  if (raw.wave !== undefined && wave !== raw.wave) issues.push('Invalid tone; set to Sine.')
  const bpm = Number(raw.bpm)
  if (!Number.isInteger(bpm) || bpm < 30 || bpm > 240) issues.push('Tempo must be a whole number from 30 to 240 BPM.')
  const notes = typeof raw.notes === 'string' ? raw.notes : ''
  if (typeof raw.notes !== 'string') issues.push('Missing notes.')

  const song = createSong({
    id: `import-${Date.now()}-${index}-${crypto.randomUUID()}`,
    title,
    key,
    oct,
    scale: scale || 'Major',
    wave,
    bpm: Number.isFinite(bpm) ? bpm : 90,
    notes,
    source: 'imported',
  })
  const noteIssues = validateSong(song)
  for (const issue of noteIssues) if (!issues.includes(issue)) issues.push(issue)
  return { song, issues }
}

function parseTextSongs(text: string): Record<string, unknown>[] {
  return text.trim().split(/\r?\n\s*\r?\n/).filter(block => block.trim()).map((block, index) => {
    const fields: Record<string, unknown> = {}
    for (const line of block.split(/\r?\n/)) {
      const match = /^\s*(Title|Key|Scale|Tempo|Notes)\s*:\s*(.*)$/i.exec(line)
      if (!match) throw new Error(`Block ${index + 1}: cannot read line “${line}”. Use Title:, Key:, Scale:, Tempo:, and Notes:.`)
      const field = match[1].toLowerCase()
      fields[field === 'tempo' ? 'bpm' : field] = field === 'tempo' ? Number(match[2]) : match[2]
    }
    return fields
  })
}

function ImportScreen({ onImport, songs, onCreateDetected, onPreviewDetected }: { onImport: (songs: Song[]) => Promise<void>; songs: Song[]; onCreateDetected: (song: Song) => void; onPreviewDetected: (song: Song) => void }) {
  const [report, setReport] = useState<ImportedSong[]>([])
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setError('')
    setSuccess('')
    setBusy(true)
    try {
      const contents = await file.text()
      let rawSongs: Record<string, unknown>[]
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed: unknown = JSON.parse(contents)
        if (!Array.isArray(parsed)) throw new Error('JSON file must contain a list of song objects.')
        rawSongs = parsed.map((item, index) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`Song ${index + 1} is not an object.`)
          return item as Record<string, unknown>
        })
      } else {
        rawSongs = parseTextSongs(contents)
      }
      if (!rawSongs.length) throw new Error('No songs were found in this file.')
      const checked = rawSongs.map(importedSong)
      await onImport(checked.map(item => item.song))
      setReport(checked)
      const needsFixing = checked.filter(item => item.issues.length).length
      setSuccess(`${checked.length} song${checked.length === 1 ? '' : 's'} imported${needsFixing ? `; ${needsFixing} need${needsFixing === 1 ? 's' : ''} fixing` : ' and ready to use'}.`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The file could not be imported.')
    } finally {
      setBusy(false)
      event.target.value = ''
    }
  }

  const exportSongs = () => {
    const exportData = songs.map(song => ({
      title: song.title,
      key: song.key,
      oct: song.oct,
      scale: ({ Major: 'major', 'Natural minor': 'minor', 'Major pentatonic': 'majpent', 'Minor pentatonic': 'minpent', Chromatic: 'chromatic' } as const)[song.scale],
      wave: song.wave,
      bpm: song.bpm,
      notes: song.notes,
    }))
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'pitchbuzz-songs.json'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
    <PageHeader eyebrow="Add songs" title="Import & export" />
    {error && <Notice warning>{error}</Notice>}
    {success && <div className="notice"><CheckCircle2 size={18} />{success}</div>}
    <AudioAnalysisCard onCreateSong={onCreateDetected} onPreviewSong={onPreviewDetected} />
    <div className="import-grid">
      <Card title="Import song file"><div className="upload-zone"><Upload size={27} /><strong>JSON list or plain text</strong><p>Import one or more songs from a file on this device.</p><button className="primary-button" onClick={() => fileInput.current?.click()} disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : <Upload size={18} />}{busy ? 'Importing…' : 'Choose a file'}</button><input ref={fileInput} className="visually-hidden" type="file" accept=".json,.txt,application/json,text/plain" onChange={event => void handleFile(event)} /></div></Card>
      <Card title="Export your library"><div className="upload-zone"><Download size={27} /><strong>Keep a backup</strong><p>Download all {songs.length} song{songs.length === 1 ? '' : 's'} as a JSON list.</p><button className="secondary-button" onClick={exportSongs} disabled={!songs.length}><Download size={18} />Export JSON</button></div></Card>
    </div>
    <Card title="Plain text format"><pre className="format-example">{`Title: Morning practice\nKey: C\nScale: Major\nTempo: 90\nNotes: Sa:1 Re:1 Ga:1 Sa':2`}</pre></Card>
    {report.length > 0 && <Card title="Import validation"><div className="import-report">{report.map(({ song, issues }) => <div className="report-row" key={song.id}><div><strong>{song.title || 'Untitled song'}</strong><span>{issues.length ? issues.join(' ') : 'Ready to use'}</span></div>{issues.length ? <AlertCircle size={19} className="report-warning" /> : <Check size={19} className="report-ok" />}</div>)}</div></Card>}
  </motion.div>
}

interface SendState {
  status: 'idle' | 'sending' | 'success' | 'error'
  progress: number
  bytes: number
  reply: string
}

function DeviceScreen({ selectedCount, sendCount, estimatedBytes, sendState, onSend, onRetry, connected, deviceName }: { selectedCount: number; sendCount: number; estimatedBytes: number | null; sendState: SendState; onSend: () => void; onRetry: () => void; connected: boolean; deviceName: string }) {
  const size = sendState.bytes || estimatedBytes
  const sizeError = estimatedBytes !== null && estimatedBytes > 8192
  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
    <PageHeader eyebrow="PitchBuzz Lite" title="Send songs" />
    <div className="device-summary"><div className="device-orb small"><Radio size={25} /></div><div><strong>{connected ? deviceName : 'No device connected'}</strong><span>{connected ? 'Ready to receive your songs' : 'Connect a PitchBuzz device or use demo mode.'}</span></div><span className={`connection-tag ${connected ? 'ready' : ''}`}>{connected ? 'Connected' : 'Offline'}</span></div>
    <Card title="Transfer"><div className="transfer-stats"><div><span>Songs selected</span><strong>{selectedCount}</strong><small>{sendCount} will be sent</small></div><div><span>Payload size</span><strong>{size === null ? '—' : size} <small>bytes</small></strong></div></div>
      {sendCount > 20 && <Notice warning>The device accepts up to 20 songs. Deselect {sendCount - 20} song{sendCount - 20 === 1 ? '' : 's'} before sending.</Notice>}
      {selectedCount > sendCount && <Notice>{selectedCount - sendCount} selected song{selectedCount - sendCount === 1 ? ' is' : 's are'} hidden on device and will not be sent.</Notice>}
      {selectedCount > 0 && sendCount === 0 && <Notice warning>None of the selected songs are set to show on device. Turn on “Show on device” in the song editor.</Notice>}
      {sizeError && <Notice warning>This payload is {estimatedBytes} bytes; the device limit is 8192 bytes. Deselect songs to reduce its size.</Notice>}
      {sendCount > 0 && size === null && <Notice warning>Fix the selected songs' titles, tempo, key, or notes before sending.</Notice>}
      <div className="progress-track" role="progressbar" aria-label="Transfer progress" aria-valuenow={sendState.progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${sendState.progress}%` }} /></div>
      <div className={`reply-box ${sendState.status}`}><span className="reply-indicator">{sendState.status === 'sending' ? <LoaderCircle className="spin" size={18} /> : sendState.status === 'success' ? <CheckCircle2 size={18} /> : sendState.status === 'error' ? <AlertCircle size={18} /> : <Radio size={18} />}</span><div><strong>{sendState.status === 'sending' ? 'Sending to device…' : sendState.status === 'success' ? 'Transfer complete' : sendState.status === 'error' ? 'Transfer failed' : 'Device reply'}</strong><span>{sendState.reply || 'Device response will appear here.'}</span></div></div>
      <div className="transfer-actions"><button className="primary-button" disabled={!connected || sendState.status === 'sending' || sendCount === 0 || sendCount > 20 || sizeError || size === null} onClick={onSend}>{sendState.status === 'sending' ? <LoaderCircle className="spin" size={18} /> : <Bluetooth size={18} />}{sendState.status === 'sending' ? 'Sending…' : 'Send selected songs'}</button>{sendState.status === 'error' && <button className="secondary-button" onClick={onRetry}>Try again</button>}</div>
    </Card>
    <p className="protocol-hint">Up to 20 songs · 8 KB payload limit · CRC32 verified</p>
  </motion.div>
}

function App() {
  const [screen, setScreen] = useState<Screen>('Connect')
  const [songs, setSongs] = useState<Song[]>([])
  const [draft, setDraft] = useState<Song | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [storageError, setStorageError] = useState('')
  const [connection, setConnection] = useState<ConnectProps['connection']>('notConnected')
  const [deviceName, setDeviceName] = useState('')
  const [demo, setDemo] = useState(false)
  const [connectError, setConnectError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [sendState, setSendState] = useState<SendState>({ status: 'idle', progress: 0, bytes: 0, reply: '' })
  const [previewSong, setPreviewSong] = useState<Song | null>(null)
  const transport = useRef<DeviceTransport | null>(null)
  const disconnectCleanup = useRef<(() => void) | null>(null)
  const lastSendSongs = useRef<Song[]>([])

  useEffect(() => {
    listSongs().then(loaded => {
      setSongs(loaded)
      setSelected(new Set(loaded.filter(song => song.source === 'example').map(song => song.id)))
    }).catch(error => setStorageError(error instanceof Error ? error.message : 'Song library could not be loaded.'))
  }, [])

  useEffect(() => () => {
    disconnectCleanup.current?.()
    transport.current?.close()
  }, [])

  const saveLibrary = async (updated: Song[]) => {
    try {
      await saveSongs(updated)
      setSongs(updated)
      setStorageError('')
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : 'Song library could not be saved.')
      throw error
    }
  }

  const openNew = () => { setSaveError(''); setDraft(createSong()); setScreen('Editor') }
  const openEdit = (song: Song) => { setSaveError(''); setDraft({ ...song }); setScreen('Editor') }
  const openPreview = (song: Song) => { setPreviewSong(song); setScreen('Preview') }
  const openDetectedEditor = (song: Song) => { setSaveError(''); setDraft({ ...song }); setScreen('Editor') }

  const duplicateSong = async (song: Song) => {
    const duplicate = createSong({ ...song, id: crypto.randomUUID(), title: `Copy of ${song.title}`.slice(0, 40), createdAt: Date.now(), updatedAt: Date.now() })
    try {
      await saveSong(duplicate)
      setSongs(current => [duplicate, ...current])
      setSelected(current => new Set(current).add(duplicate.id))
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : 'The song could not be duplicated.')
    }
  }

  const removeSong = async (song: Song) => {
    try {
      await deleteSong(song.id)
      setSongs(current => current.filter(item => item.id !== song.id))
      setSelected(current => { const next = new Set(current); next.delete(song.id); return next })
      if (draft?.id === song.id) setDraft(null)
      if (previewSong?.id === song.id) setPreviewSong(null)
      setStorageError('')
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : 'The song could not be deleted.')
    }
  }

  const saveDraft = async () => {
    if (!draft) return
    const issues = validateSong(draft)
    if (issues.length) { setSaveError(issues.join(' ')); return }
    try {
      await saveSong(draft)
      setSongs(current => current.some(song => song.id === draft.id)
        ? current.map(song => song.id === draft.id ? draft : song)
        : [draft, ...current])
      setSaveError('')
      setStorageError('')
      setSendState({ status: 'idle', progress: 0, bytes: 0, reply: '' })
      setScreen('Library')
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The song could not be saved.')
    }
  }

  const toggleSelection = (id: string, checked: boolean) => {
    setSelected(current => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
    setSendState({ status: 'idle', progress: 0, bytes: 0, reply: '' })
  }

  const handleConnect = async () => {
    setConnection('connecting')
    setConnectError('')
    try {
      const result = await connectPitchBuzz()
      disconnectCleanup.current?.()
      transport.current?.close()
      transport.current = result.transport
      setDeviceName(result.name)
      setDemo(false)
      setConnection('connected')
      disconnectCleanup.current = result.transport.onDisconnect(() => {
        transport.current = null
        setConnection('disconnected')
        setSendState(current => current.status === 'sending' ? { ...current, status: 'error', reply: 'Device disconnected during transfer. Your songs are still saved.' } : current)
      })
    } catch (error) {
      setConnection('disconnected')
      setConnectError(error instanceof Error ? error.message : 'Could not connect to PitchBuzz.')
    }
  }

  const handleDemo = () => {
    disconnectCleanup.current?.()
    transport.current?.close()
    transport.current = new DemoTransport()
    setDeviceName('PitchBuzz Demo')
    setDemo(true)
    setConnection('connected')
    setConnectError('')
    setScreen('Library')
  }

  const disconnect = () => {
    disconnectCleanup.current?.()
    disconnectCleanup.current = null
    transport.current?.close()
    transport.current = null
    setConnection('disconnected')
    setDeviceName('')
    setDemo(false)
  }

  const startReplyWait = (activeTransport: DeviceTransport) => {
    let unregister = () => {}
    let unregisterDisconnect = () => {}
    let timer = 0
    let settled = false
    let resolveReply: (reply: string | null) => void = () => {}
    const promise = new Promise<string | null>(resolve => { resolveReply = resolve })
    const settle = (reply: string | null) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      unregister()
      unregisterDisconnect()
      resolveReply(reply)
    }
    unregister = activeTransport.onNotify(message => settle(message))
    unregisterDisconnect = activeTransport.onDisconnect(() => settle('__DISCONNECTED__'))
    return {
      promise,
      arm: () => {
        if (!settled) timer = window.setTimeout(() => settle(null), 10_000)
      },
      cancel: () => settle(null),
    }
  }

  const sendSongs = async (items: Song[]) => {
    setScreen('Device')
    setSendState({ status: 'sending', progress: 0, bytes: 0, reply: 'Preparing transfer…' })
    let waiter: ReturnType<typeof startReplyWait> | null = null
    try {
      const activeTransport = transport.current
      if (!activeTransport || connection !== 'connected') throw new Error('Connect a device before sending songs.')
      lastSendSongs.current = items
      const { bytes } = buildPayload(items)
      setSendState({ status: 'sending', progress: 0, bytes: bytes.length, reply: 'Listening for the device reply…' })
      waiter = startReplyWait(activeTransport)
      await activeTransport.write(encodeHeader(bytes.length, crc32(bytes)))
      const chunkCount = Math.ceil(bytes.length / 180)
      for (let offset = 0; offset < bytes.length; offset += 180) {
        if (transport.current !== activeTransport) throw new Error('Device disconnected during transfer. Your songs are still saved.')
        await activeTransport.write(bytes.slice(offset, offset + 180))
        const sent = Math.min(offset + 180, bytes.length)
        setSendState({ status: 'sending', progress: Math.round(sent / bytes.length * 100), bytes: bytes.length, reply: `Sending packet ${Math.ceil(sent / 180)} of ${chunkCount}…` })
      }
      waiter.arm()
      const reply = await waiter.promise
      if (reply === '__DISCONNECTED__') throw new Error('Device disconnected during transfer. Your songs are still saved.')
      if (!reply) throw new Error('No reply within 10 seconds. Check the device connection and try again.')
      if (reply === 'OK') setSendState({ status: 'success', progress: 100, bytes: bytes.length, reply: 'OK — all selected songs are on the device.' })
      else if (reply.startsWith('ERR')) throw new Error(`Device replied ${reply}. The transfer was not saved; check the song data and try again.`)
      else throw new Error(`Unexpected device reply: ${reply}`)
    } catch (error) {
      waiter?.cancel()
      setSendState(current => ({ ...current, status: 'error', reply: error instanceof Error ? error.message : 'Transfer failed. Try again.' }))
    }
  }

  const selectedSongs = useMemo(() => songs.filter(song => selected.has(song.id)), [songs, selected])
  const deviceSongs = useMemo(() => selectedSongs.filter(song => song.showOnDevice), [selectedSongs])
  const estimatedBytes = useMemo(() => {
    try { return deviceSongs.length ? estimatePayloadSize(deviceSongs) : 0 }
    catch { return null }
  }, [deviceSongs])
  const runImport = async (imported: Song[]) => {
    const updated = [...imported, ...songs]
    await saveLibrary(updated)
    setSelected(current => new Set([...current, ...imported.map(song => song.id)]))
  }

  const content = {
    Connect: <ConnectScreen connection={connection} deviceName={deviceName} demo={demo} error={connectError} onConnect={() => void handleConnect()} onDemo={handleDemo} onDisconnect={disconnect} />,
    Library: <LibraryScreen songs={songs} selected={selected} onSelect={toggleSelection} onNew={openNew} onEdit={openEdit} onDuplicate={duplicateSong} onDelete={removeSong} onPreview={openPreview} />,
    Editor: draft ? <EditorScreen song={draft} saveError={saveError} onChange={setDraft} onSave={() => void saveDraft()} onBack={() => setScreen('Library')} /> : <LibraryScreen songs={songs} selected={selected} onSelect={toggleSelection} onNew={openNew} onEdit={openEdit} onDuplicate={duplicateSong} onDelete={removeSong} onPreview={openPreview} />,
    Preview: <PreviewScreen song={previewSong} songs={songs} onChoose={openPreview} />,
    Import: <ImportScreen songs={songs} onImport={runImport} onCreateDetected={openDetectedEditor} onPreviewDetected={openPreview} />,
    Device: <DeviceScreen selectedCount={selectedSongs.length} sendCount={deviceSongs.length} estimatedBytes={estimatedBytes} sendState={sendState} onSend={() => void sendSongs(deviceSongs)} onRetry={() => void sendSongs(lastSendSongs.current)} connected={connection === 'connected'} deviceName={deviceName} />,
  }[screen]

  return <div className="app-shell">
    <aside className="sidebar" aria-label="Primary navigation">
      <div className="brand"><div className="brand-mark">P</div><div><strong>PitchBuzz</strong><span>COMPANION</span></div></div>
      <nav>{navItems.map(({ label, icon: Icon }) => <button key={label} className={screen === label ? 'nav-item active' : 'nav-item'} onClick={() => label === 'Editor' && !draft ? openNew() : setScreen(label)} aria-current={screen === label ? 'page' : undefined}><Icon size={20} /><span>{label}</span>{label === 'Device' && sendState.status === 'sending' && <span className="nav-pulse" />}</button>)}</nav>
      <div className="sidebar-status"><span className={connection === 'connected' ? 'dot active' : 'dot'} /><div><strong>{connection === 'connected' ? demo ? 'Demo connected' : deviceName : 'Not connected'}</strong><span>{connection === 'connected' ? 'Ready to send songs' : 'Connect a device to begin'}</span></div></div>
    </aside>
    <main className="main-content">
      {storageError && <div className="storage-error" role="alert">{storageError}<button aria-label="Dismiss error" onClick={() => setStorageError('')}><X size={17} /></button></div>}
      {content}
    </main>
    {screen === 'Library' && <div className="send-bar"><div><strong>{selectedSongs.length} song{selectedSongs.length === 1 ? '' : 's'} selected</strong><span>{deviceSongs.length > 20 ? 'Choose 20 or fewer' : estimatedBytes === null ? 'Fix invalid songs before sending' : `${deviceSongs.length} to send · ${selectedSongs.length - deviceSongs.length} hidden · ${estimatedBytes} bytes`}</span></div><button className="primary-button" disabled={deviceSongs.length === 0 || deviceSongs.length > 20} onClick={() => void sendSongs(deviceSongs)}><Bluetooth size={18} />Send to device</button></div>}
    <nav className="bottom-nav" aria-label="Primary navigation">{navItems.map(({ label, icon: Icon }) => <button key={label} className={screen === label ? 'bottom-item active' : 'bottom-item'} onClick={() => label === 'Editor' && !draft ? openNew() : setScreen(label)} aria-current={screen === label ? 'page' : undefined}><Icon size={20} /><span>{label}</span></button>)}</nav>
  </div>
}

export default App
