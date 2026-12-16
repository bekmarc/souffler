/* Un seul son à la fois dans la page, et aucun pendant que le micro écoute. */

type SessionType = 'auto' | 'playback' | 'play-and-record'

const getSession = () => (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { audioSession?: { type: SessionType } }).audioSession)

let recordings = 0

/**
 * Sur iPhone et iPad, la page reste en mode micro après un enregistrement : la première lecture est alors muette.
 * On annonce donc ce qu'on va faire. Ailleurs, ce réglage n'existe pas et rien ne change.
 */
export function setSession(type: SessionType) {
  if (type === 'play-and-record') recordings++
  const session = getSession()
  if (!session) return
  try {
    session.type = type
  } catch {
    // Un navigateur qui refuse garde son réglage habituel.
  }
}

/**
 * Toujours sur iPhone et iPad : un son chargé en mode micro reste muet à sa première lecture. On le recharge, au même endroit.
 * À appeler pendant le geste, avec le numéro rendu la fois d'avant (0 au début) ; rend le nouveau.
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

/** Arrête le son en cours. `stop` sera appelé quand un autre prendra la place. */
export function takeTurn(stop: () => void) {
  if (current !== stop) current?.()
  current = stop
  setSession('playback')
}

export function leaveTurn(stop: () => void) {
  // Un autre son a pu prendre la place : on ne touche pas à son réglage.
  if (current !== stop) return
  current = null
  setSession('auto')
}

export function hush() {
  current?.()
  current = null
}
