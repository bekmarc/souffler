import { createMeter } from './microphone'
import { leaveTurn, takeTurn } from './playback'

export type SpeakerStatus =
  | 'idle'
  | 'loading'
  | 'speaking'
  | 'blocked' // the browser waits for a gesture before letting any sound out
  | 'failed'

/** Plays the reply of the assistant, and measures its volume for the animation. */
export function createSpeaker(onEnd: () => void) {
  let status: SpeakerStatus = 'idle'
  const listeners = new Set<() => void>()
  const set = (next: SpeakerStatus) => {
    if (next === status) return
    status = next
    for (const listener of listeners) listener()
  }

  let context: AudioContext | null = null
  let element: HTMLAudioElement | null = null
  let measure: (() => number) | null = null
  let clean = () => {}

  const stop = () => {
    clean()
    clean = () => {}
    element = null
    measure = null
    leaveTurn(stopAndTell)
    set('idle')
  }
  const stopAndTell = () => {
    if (element === null) return
    stop()
    onEnd()
  }

  const open = (src: string | Blob, readable: boolean) => {
    const audio = new Audio()
    const url = typeof src === 'string' ? src : URL.createObjectURL(src)
    // Without this request, the volume of a file from another site could not be read, and its sound would be cut.
    if (typeof src === 'string' && readable) audio.crossOrigin = 'anonymous'
    audio.src = url

    let node: MediaElementAudioSourceNode | null = null
    if (readable && context?.state === 'running') {
      const analyser = context.createAnalyser()
      node = context.createMediaElementSource(audio)
      node.connect(analyser)
      node.connect(context.destination)
      measure = createMeter(analyser)
    }
    element = audio
    clean = () => {
      audio.pause()
      audio.removeAttribute('src')
      node?.disconnect()
      if (url !== src) URL.revokeObjectURL(url)
    }

    const fail = () => {
      if (element !== audio) return
      clean()
      measure = null
      // The site does not allow reading the volume: play anyway, with an imitated movement.
      if (typeof src === 'string' && readable) return open(src, false)
      stop()
      set('failed')
      onEnd()
    }
    audio.addEventListener('playing', () => element === audio && set('speaking'))
    audio.addEventListener('ended', () => element === audio && stopAndTell())
    audio.addEventListener('error', fail)
    start(audio, fail)
  }

  const start = (audio: HTMLAudioElement, fail: () => void) => {
    audio.play().catch((reason: unknown) => {
      if (element !== audio) return
      if (reason instanceof DOMException && reason.name === 'NotAllowedError') set('blocked')
      else if (!(reason instanceof DOMException && reason.name === 'AbortError')) fail()
    })
  }

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    getStatus: () => status,
    /** Call it during a gesture: browsers only open the sound at that moment. */
    unlock: () => {
      context ??= new AudioContext()
      if (context.state !== 'running') void context.resume()
    },
    play: (src: string | Blob) => {
      stop()
      takeTurn(stopAndTell)
      set('loading')
      open(src, true)
    },
    /** After a gesture, when the browser had blocked the sound. */
    retry: () => {
      if (element) start(element, stopAndTell)
    },
    /** Cuts the reply short, and tells the app. */
    interrupt: () => {
      stopAndTell()
      if (status === 'failed') set('idle')
    },
    /** On unmount: cuts without telling anyone. */
    destroy: () => {
      stop()
      void context?.close()
      context = null
    },
    level: () => {
      if (status !== 'speaking') return 0
      if (measure) return measure()
      const time = performance.now()
      return 0.4 + 0.3 * Math.sin(time / 130) * Math.sin(time / 310)
    },
    elapsed: () => (element?.currentTime ?? 0) * 1000,
    peaks: () => NONE,
  }
}

const NONE: number[] = []

export type Speaker = ReturnType<typeof createSpeaker>
