/* Le moteur de l'enregistreur. Il ne connaît ni React ni le navigateur : on lui
   donne de quoi ouvrir un micro, il décide de ce qui se passe ensuite. */

export type Recording = {
  blob: Blob
  /** En millisecondes. Mesurée par nous : les fichiers WebM n'indiquent pas toujours la leur. */
  duration: number
  /** Le volume au fil du temps, de 0 à 1. À garder avec le message pour dessiner son onde. */
  peaks: number[]
}

export type RecorderError =
  | 'denied' // la personne, ou le navigateur, refuse le micro
  | 'no-microphone' // aucun micro branché
  | 'unsupported' // navigateur trop ancien, ou page sans HTTPS
  | 'failed' // micro pris par une autre application, ou panne
  | 'send' // l'envoi a échoué, le message est gardé

export type RecorderState = {
  status: 'idle' | 'requesting' | 'recording' | 'review' | 'sending'
  /** L'enregistrement continue sans garder le doigt posé. */
  locked: boolean
  /** Rien entendu depuis le début : micro coupé, ou mauvais micro. */
  silent: boolean
  /** Il reste moins de dix secondes. */
  ending: boolean
  /** Comment le dernier message s'est terminé. Sert à l'annoncer aux lecteurs d'écran. */
  outcome: 'sent' | 'discarded' | null
  error: RecorderError | null
  recording: Recording | null
}

export type Microphone = {
  /** Volume du moment, de 0 à 1. */
  level: () => number
  /** Termine l'enregistrement et rend le fichier. */
  stop: () => Promise<Blob>
  /** Éteint le micro. Peut être appelé plusieurs fois. */
  close: () => void
}

export type RecorderOptions = {
  /** `onLost` : le micro a disparu en cours de route (débranché, appel entrant). */
  openMicrophone: (onLost: () => void) => Promise<Microphone>
  onSend: (recording: Recording) => void | Promise<void>
  maxDuration: () => number
  /** Faire réécouter avant d'envoyer, même en relâchant le bouton. */
  reviewFirst: () => boolean
  now?: () => number
}

/** Un volume toutes les 60 ms : assez pour une onde vivante. */
export const SAMPLE = 60
/** En dessous, c'est un appui bref : on passe en mains libres au lieu d'envoyer un message vide. */
export const HOLD = 350
/** Le compte à rebours de la fin. */
export const COUNTDOWN = 10_000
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
  // Chaque enregistrement a son numéro. Une réponse tardive d'un ancien est ignorée.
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
    // Un onglet en arrière-plan ralentit les minuteurs : on comble les volumes manqués.
    while (peaks.length * SAMPLE < elapsed()) peaks.push(level)
    if (level > SILENCE_LEVEL) heard = true
    const silent = !heard && elapsed() > SILENCE_DELAY
    const ending = maxDuration() > COUNTDOWN && maxDuration() - elapsed() <= COUNTDOWN
    if (silent !== state.silent || ending !== state.ending) set({ silent, ending })
    // Au bout du temps permis, on s'arrête sans jamais envoyer tout seul.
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

  /** `held` : un doigt est posé sur le bouton. Sinon, on est tout de suite en mains libres. */
  const start = async (held: boolean) => {
    if (state.status !== 'idle') return
    const mine = ++take
    set({ ...IDLE, status: 'requesting', locked: !held })
    try {
      const opened = await openMicrophone(() => {
        if (mine === take) void finish(false)
      })
      // Annulé pendant la demande d'autorisation : on éteint le micro aussitôt.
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

  /** Le doigt quitte le bouton. */
  const letGo = () => {
    if (state.locked) return
    // La question « Autoriser le micro ? » fait lâcher le bouton : on continue en mains libres.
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
      // Le message reste là : on ne redemande jamais à quelqu'un de tout redire.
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
    /** Les volumes déjà relevés. À lire seulement. */
    peaks: () => peaks,
    level: () => (state.status === 'recording' ? (microphone?.level() ?? 0) : 0),
    start,
    letGo,
    lock,
    stop: () => finish(false),
    send,
    cancel,
    /** Au démontage : éteint le micro et oublie tout, même un envoi en cours d'affichage. */
    destroy: () => {
      take++
      release()
      state = IDLE
    },
  }
}

export type Recorder = ReturnType<typeof createRecorder>

/** Ramène une onde à `count` barres, en gardant le volume le plus fort de chaque morceau. */
export function resample(peaks: readonly number[], count: number) {
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * peaks.length) / count)
    const to = Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / count))
    return peaks.slice(from, to).reduce((max, peak) => Math.max(max, peak), 0)
  })
}

const QUIET = -55
const LOUD = -18
/** L'oreille entend en décibels : une voix normale doit remplir l'onde, pas rester une ligne plate. */
export const loudness = (rms: number) => Math.min(1, Math.max(0, (20 * Math.log10(Math.max(rms, 1e-6)) - QUIET) / (LOUD - QUIET)))

export const formatTime = (ms: number) => {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
