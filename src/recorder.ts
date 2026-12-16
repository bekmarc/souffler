/* The engine of the recorder. It knows neither React nor the browser: it is given
   a way to open a microphone, and decides what happens next. */

export type Recording = {
  blob: Blob
  /** In milliseconds. Measured by us: WebM files do not always contain theirs. */
  duration: number
  /** The volume over time, from 0 to 1. Save it with the message to draw its wave. */
  peaks: number[]
}

export type RecorderError =
  | 'denied' // the person, or the browser, refuses the microphone
  | 'no-microphone' // no microphone plugged in
  | 'unsupported' // browser too old, or page without HTTPS
  | 'failed' // microphone used by another app, or broken
  | 'send' // sending failed, the message is kept

export type RecorderState = {
  status: 'idle' | 'requesting' | 'recording' | 'review' | 'sending'
  /** Recording goes on without a finger on the button. */
  locked: boolean
  /** Nothing heard since the start: microphone muted, or the wrong one. */
  silent: boolean
  /** Less than ten seconds left. */
  ending: boolean
  /** How the last message ended. Used to tell screen readers. */
  outcome: 'sent' | 'discarded' | null
  error: RecorderError | null
  recording: Recording | null
}

export type Microphone = {
  /** Current volume, from 0 to 1. */
  level: () => number
  /** Ends the recording and returns the file. */
  stop: () => Promise<Blob>
  /** Turns the microphone off. Can be called several times. */
  close: () => void
}

export type RecorderOptions = {
  /** `onLost`: the microphone disappeared along the way (unplugged, incoming call). */
  openMicrophone: (onLost: () => void) => Promise<Microphone>
  onSend: (recording: Recording) => void | Promise<void>
  maxDuration: () => number
  /** Listen again before sending, even when letting go of the button. */
  reviewFirst: () => boolean
  now?: () => number
}

/** One volume every 60 ms: enough for a lively wave. */
export const SAMPLE = 60
/** Below this, it is a quick press: go hands-free instead of sending an empty message. */
export const HOLD = 350
/** The countdown at the end. */
const COUNTDOWN = 10_000
const SILENCE_DELAY = 2500
const SILENCE_LEVEL = 0.01

const IDLE: RecorderState = { status: 'idle', locked: false, silent: false, ending: false, outcome: null, error: null, recording: null }

const errorOf = (reason: unknown): RecorderError => {
  const name = reason instanceof Error ? reason.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'no-microphone'
  if (name === 'NotSupportedError') return 'unsupported'
  return 'failed'
}

export function createRecorder({ openMicrophone, onSend, maxDuration, reviewFirst, now = () => performance.now() }: RecorderOptions) {
  let state = IDLE
  const listeners = new Set<() => void>()
  const set = (patch: Partial<RecorderState>) => {
    state = { ...state, ...patch }
    for (const listener of listeners) listener()
  }

  let microphone: Microphone | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  let startedAt = 0
  let peaks: number[] = []
  let heard = false
  let stopping = false
  // Each recording has its number. A late answer from an old one is ignored.
  let take = 0

  const elapsed = () => (state.status === 'recording' ? Math.min(now() - startedAt, maxDuration()) : (state.recording?.duration ?? 0))

  const release = () => {
    clearInterval(timer)
    microphone?.close()
    microphone = null
    stopping = false
  }

  const tick = () => {
    const level = Math.min(1, Math.max(0, microphone?.level() ?? 0))
    // A background tab slows timers down: fill in the missed volumes.
    while (peaks.length * SAMPLE < elapsed()) peaks.push(level)
    if (level > SILENCE_LEVEL) heard = true
    const silent = !heard && elapsed() > SILENCE_DELAY
    const ending = maxDuration() > COUNTDOWN && maxDuration() - elapsed() <= COUNTDOWN
    if (silent !== state.silent || ending !== state.ending) set({ silent, ending })
    // When time is up, stop, but never send on its own.
    if (elapsed() >= maxDuration()) void finish(false)
  }

  const finish = async (thenSend: boolean) => {
    if (state.status !== 'recording' || stopping || !microphone) return
    stopping = true
    clearInterval(timer)
    const mine = take
    const duration = Math.round(elapsed())
    try {
      const blob = await microphone.stop()
      if (mine !== take) return
      if (blob.size === 0) throw new Error('Empty recording')
      release()
      set({ ...IDLE, status: 'review', recording: { blob, duration, peaks } })
      if (thenSend) await send()
    } catch {
      if (mine !== take) return
      release()
      set({ ...IDLE, error: 'failed' })
    }
  }

  const lock = () => {
    if (!state.locked && (state.status === 'recording' || state.status === 'requesting')) set({ locked: true })
  }

  /** `held`: a finger is on the button. Otherwise, hands-free right away. */
  const start = async (held: boolean) => {
    if (state.status !== 'idle') return
    const mine = ++take
    set({ ...IDLE, status: 'requesting', locked: !held })
    try {
      const opened = await openMicrophone(() => {
        if (mine === take) void finish(false)
      })
      // Cancelled during the permission question: turn the microphone off at once.
      if (mine !== take) return opened.close()
      microphone = opened
      peaks = []
      heard = false
      startedAt = now()
      timer = setInterval(tick, SAMPLE)
      set({ status: 'recording' })
    } catch (reason) {
      if (mine === take) set({ ...IDLE, error: errorOf(reason) })
    }
  }

  /** The finger leaves the button. */
  const letGo = () => {
    if (state.locked) return
    // The “Allow the microphone?” question makes people let go: carry on hands-free.
    if (state.status === 'requesting') lock()
    else if (state.status === 'recording') {
      if (elapsed() < HOLD) lock()
      else void finish(!reviewFirst())
    }
  }

  const cancel = () => {
    if (state.status === 'sending') return
    take++
    release()
    set({ ...IDLE, outcome: 'discarded' })
  }

  const send = async () => {
    if (state.status === 'recording') return finish(true)
    const { recording } = state
    if (state.status !== 'review' || !recording) return
    const mine = take
    set({ status: 'sending', error: null })
    try {
      await onSend(recording)
      if (mine === take) set({ ...IDLE, outcome: 'sent' })
    } catch {
      // The message stays: never ask someone to say it all again.
      if (mine === take) set({ status: 'review', error: 'send' })
    }
  }

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    getState: () => state,
    elapsed,
    /** What is left, in milliseconds, during the last ten seconds. `null` before. */
    left: () => (maxDuration() > COUNTDOWN && maxDuration() - elapsed() <= COUNTDOWN ? maxDuration() - elapsed() : null),
    /** The volumes measured so far. Read only. */
    peaks: () => peaks,
    level: () => (state.status === 'recording' ? (microphone?.level() ?? 0) : 0),
    start,
    letGo,
    lock,
    stop: () => finish(false),
    send,
    cancel,
    /** On unmount: turns the microphone off and forgets everything, even a message being sent. */
    destroy: () => {
      take++
      release()
      state = IDLE
    },
  }
}

export type Recorder = ReturnType<typeof createRecorder>

/** Brings a wave down to `count` bars, keeping the loudest volume of each part. */
export function resample(peaks: readonly number[], count: number) {
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * peaks.length) / count)
    const to = Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / count))
    return peaks.slice(from, to).reduce((max, peak) => Math.max(max, peak), 0)
  })
}

const QUIET = -55
const LOUD = -18
/** Ears hear in decibels: a normal voice must fill the wave, not stay a flat line. */
export const loudness = (rms: number) => Math.min(1, Math.max(0, (20 * Math.log10(Math.max(rms, 1e-6)) - QUIET) / (LOUD - QUIET)))

export const formatTime = (ms: number) => {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
