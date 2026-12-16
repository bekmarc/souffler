/* One sound at a time on the page, and none while the microphone listens. */

type SessionType = 'auto' | 'playback' | 'play-and-record'

const getSession = () => (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { audioSession?: { type: SessionType } }).audioSession)

let recordings = 0

/**
 * On iPhone and iPad, the page stays in microphone mode after a recording: the first playback is then silent.
 * So we say what we are about to do. Elsewhere, this setting does not exist and nothing changes.
 */
export function setSession(type: SessionType) {
  if (type === 'play-and-record') recordings++
  const session = getSession()
  if (!session) return
  try {
    session.type = type
  } catch {
    // A browser that refuses keeps its usual setting.
  }
}

/**
 * Still on iPhone and iPad: a sound loaded in microphone mode stays silent the first time it plays. Reload it, at the same place.
 * Call it during the gesture, with the number returned the time before (0 at first); it returns the new one.
 */
export function refresh(audio: HTMLAudioElement, seen: number) {
  if (seen === recordings || !getSession()) return seen
  const at = audio.currentTime
  audio.load()
  if (at > 0) {
    audio.currentTime = at
    audio.addEventListener('loadedmetadata', () => (audio.currentTime = at), { once: true })
  }
  return recordings
}

let current: (() => void) | null = null

/** Stops the sound that is playing. `stop` will be called when another one takes its place. */
export function takeTurn(stop: () => void) {
  if (current !== stop) current?.()
  current = stop
  setSession('playback')
}

export function leaveTurn(stop: () => void) {
  // Another sound may have taken its place: leave its setting alone.
  if (current !== stop) return
  current = null
  setSession('auto')
}

export function hush() {
  current?.()
  current = null
}
