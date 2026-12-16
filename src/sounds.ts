/* Small sounds, made on the spot: no file to load.
   Those of the start and of the lock play while the microphone listens: `hideSounds` removes them from the message. */

/** Each note slides from one frequency to another: from, to, start and length in seconds. */
type Note = [from: number, to: number, at: number, length: number]

const SOUNDS = {
  /** Two rising notes: your turn. High, above most of the voice: they can be removed without hurting it. */
  start: [
    [1319, 1319, 0, 0.05],
    [1976, 1976, 0.045, 0.065],
  ],
  /** A click: you can let go. */
  lock: [
    [1976, 1976, 0, 0.035],
    [2637, 2637, 0.04, 0.045],
  ],
  /** The same ones, backwards: it is over. */
  stop: [
    [1976, 1976, 0, 0.06],
    [1319, 1319, 0.05, 0.08],
  ],
  send: [[560, 1120, 0, 0.14]],
  discard: [[420, 190, 0, 0.16]],
  error: [
    [240, 240, 0, 0.09],
    [200, 200, 0.12, 0.13],
  ],
} satisfies Record<string, Note[]>

export type SoundName = keyof typeof SOUNDS

const VOLUME = 0.12
/** Ears are more sensitive to high notes: at the same volume, these sounds would seem louder than the others. */
const QUIETER: Partial<Record<SoundName, number>> = { start: 0.07, stop: 0.07, lock: 0.04 }

/** How deep to dig around a note, in decibels, and how wide. */
const DEPTH = -40
const WIDTH = 14
/** The sound lingers in the room: keep digging a little after it. */
const TAIL = 0.2

let own: AudioContext | null = null
/** The open microphone: its engine is already allowed, and already in the right mode on iPhone and iPad. */
let live: { context: AudioContext; filters: Map<number, BiquadFilterNode> } | null = null
let rest: ReturnType<typeof setTimeout> | undefined

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Sends the microphone through filters, one for each note played while it listens.
 * They do nothing most of the time, and dig in while a sound plays: it disappears from the message, the voice stays.
 * So recording can start at once, without waiting for the end of the sound.
 */
export function hideSounds(context: AudioContext, microphone: AudioNode) {
  const filters = new Map<number, BiquadFilterNode>()
  let last = microphone
  for (const frequency of new Set([...SOUNDS.start, ...SOUNDS.lock].map(([note]) => note))) {
    const filter = context.createBiquadFilter()
    filter.type = 'peaking'
    filter.frequency.value = frequency
    filter.Q.value = WIDTH
    filter.gain.value = 0
    last = last.connect(filter)
    filters.set(frequency, filter)
  }
  live = { context, filters }
  return last
}

export const forgetMicrophone = (context: AudioContext) => {
  if (live?.context === context) live = null
}

const settle = (after: number) => {
  clearTimeout(rest)
  // At rest, give the speaker back: on iPhone, an open engine disturbs the playback of messages.
  rest = setTimeout(() => void own?.suspend().catch(() => {}), after)
}

/** Call it during a click or when a finger lifts: the sending sound, which comes later, will be allowed. */
export function primeSounds() {
  if (typeof AudioContext === 'undefined') return
  own ??= new AudioContext()
  if (own.state !== 'running') void own.resume().catch(() => {})
  settle(1000)
}

/** Plays a sound, or nothing if the browser does not want it. */
export async function playSound(name: SoundName) {
  if (typeof AudioContext === 'undefined') return
  try {
    const filters = live?.filters
    const context = live?.context ?? (own ??= new AudioContext())
    if (context === own) clearTimeout(rest)
    // Before the first real gesture, the browser may refuse. A late sound would be worse than none.
    if (context.state !== 'running') await Promise.race([context.resume(), wait(250)])
    if (context.state !== 'running') return
    // A short moment ahead, so that the filters are deep before the first note.
    const now = context.currentTime + (filters ? 0.02 : 0.005)
    let end = 0
    for (const [from, to, at, length] of SOUNDS[name]) {
      const note = context.createOscillator()
      const volume = context.createGain()
      note.frequency.setValueAtTime(from, now + at)
      note.frequency.exponentialRampToValueAtTime(to, now + at + length)
      // A soft rise and fall: without them, a click can be heard.
      volume.gain.setValueAtTime(0.0001, now + at)
      volume.gain.exponentialRampToValueAtTime(QUIETER[name] ?? VOLUME, now + at + 0.012)
      volume.gain.exponentialRampToValueAtTime(0.0001, now + at + length)
      note.connect(volume).connect(context.destination)
      note.start(now + at)
      note.stop(now + at + length)
      end = Math.max(end, at + length)
      const hole = filters?.get(from)?.gain
      if (!hole) continue
      hole.cancelScheduledValues(context.currentTime)
      hole.setTargetAtTime(DEPTH, context.currentTime, 0.003)
      // Wireless earphones add a delay of their own.
      hole.setTargetAtTime(0, now + at + length + TAIL + (context.outputLatency || 0), 0.03)
    }
    if (context === own) settle(end * 1000 + 300)
  } catch {
    // A decorative sound must never prevent recording.
  }
}
