/* De petits sons, fabriqués sur place : aucun fichier à charger.
   Ceux du départ et du cadenas sont joués pendant que le micro écoute : `hideSounds` les efface du message. */

/** Chaque note glisse d'une fréquence à l'autre : de, vers, départ et durée en secondes. */
type Note = [from: number, to: number, at: number, length: number]

const SOUNDS = {
  /** Deux notes qui montent : à toi. Aiguës, au-dessus du gros de la voix : on peut les effacer sans l'abîmer. */
  start: [
    [1319, 1319, 0, 0.05],
    [1976, 1976, 0.045, 0.065],
  ],
  /** Un déclic : tu peux lâcher. */
  lock: [
    [1976, 1976, 0, 0.035],
    [2637, 2637, 0.04, 0.045],
  ],
  /** Les mêmes, à l'envers : c'est fini. */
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
/** L'oreille entend mieux l'aigu : à volume égal, ces sons paraîtraient plus forts que les autres. */
const QUIETER: Partial<Record<SoundName, number>> = { start: 0.07, stop: 0.07, lock: 0.04 }

/** Combien on creuse autour d'une note, en décibels, et sur quelle largeur. */
const DEPTH = -40
const WIDTH = 14
/** Le son traîne dans la pièce : on creuse encore un peu après lui. */
const TAIL = 0.2

let own: AudioContext | null = null
/** Le micro ouvert : son moteur est déjà autorisé, et déjà dans le bon mode sur iPhone et iPad. */
let live: { context: AudioContext; filters: Map<number, BiquadFilterNode> } | null = null
let rest: ReturnType<typeof setTimeout> | undefined

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Fait passer le micro par des filtres, un par note jouée pendant qu'il écoute.
 * Sans effet en temps normal, ils se creusent le temps d'un son : il disparaît du message, la voix reste.
 * On peut donc enregistrer dès la première seconde, sans attendre la fin du son.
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
  // Au repos, on rend le haut-parleur : sur iPhone, un moteur ouvert gêne la lecture des messages.
  rest = setTimeout(() => void own?.suspend().catch(() => {}), after)
}

/** À appeler pendant un clic ou un doigt levé : le son d'envoi, qui vient plus tard, sera autorisé. */
export function primeSounds() {
  if (typeof AudioContext === 'undefined') return
  own ??= new AudioContext()
  if (own.state !== 'running') void own.resume().catch(() => {})
  settle(1000)
}

/** Joue un son, ou rien si le navigateur n'en veut pas. */
export async function playSound(name: SoundName) {
  if (typeof AudioContext === 'undefined') return
  try {
    const filters = live?.filters
    const context = live?.context ?? (own ??= new AudioContext())
    if (context === own) clearTimeout(rest)
    // Avant le premier vrai geste, le navigateur peut refuser. Un son en retard serait pire que pas de son.
    if (context.state !== 'running') await Promise.race([context.resume(), wait(250)])
    if (context.state !== 'running') return
    // Un court instant d'avance, pour que les filtres soient creusés avant la première note.
    const now = context.currentTime + (filters ? 0.02 : 0.005)
    let end = 0
    for (const [from, to, at, length] of SOUNDS[name]) {
      const note = context.createOscillator()
      const volume = context.createGain()
      note.frequency.setValueAtTime(from, now + at)
      note.frequency.exponentialRampToValueAtTime(to, now + at + length)
      // Une montée et une descente douces : sans elles, on entend un clic.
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
      // Des écouteurs sans fil ajoutent leur propre retard.
      hole.setTargetAtTime(0, now + at + length + TAIL + (context.outputLatency || 0), 0.03)
    }
    if (context === own) settle(end * 1000 + 300)
  } catch {
    // Un son décoratif ne doit jamais empêcher d'enregistrer.
  }
}
