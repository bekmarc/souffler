/* Les animations de l'onde. Chacune est une simple fonction qui dessine une image :
   on peut donc en écrire une à soi et la passer à `wave`. */

import { SAMPLE, resample } from './recorder'

export type WaveFrame = {
  /** Déjà vidé, à la bonne échelle, et de la couleur du texte (remplissage et trait). */
  context: CanvasRenderingContext2D
  width: number
  height: number
  /** Horloge de l'animation, en millisecondes. À la lecture, elle s'arrête en pause et pendant qu'on glisse le curseur. */
  time: number
  /** Millisecondes depuis l'image précédente. `Infinity` pour une image fixe : va droit au but. */
  passed: number
  /** Durée enregistrée, ou position de lecture, en millisecondes. Elle suit le doigt : pour animer, prends `time`. */
  elapsed: number
  /** Volume du moment, adouci, de 0 à 1. */
  voice: number
  /** Tous les volumes depuis le début, jusqu'au moment présent. À lire seulement. */
  peaks: readonly number[]
  /** À la lecture : les volumes du message entier, à répartir sur la largeur. `null` pendant l'enregistrement. */
  message: readonly number[] | null
  /** La personne a demandé moins de mouvement : suis la voix, sans danse ni défilement. */
  calm: boolean
  /** Place libre, en pixels, entre `x` et le curseur de lecture : 0 ou moins dessous, `Infinity` sans curseur. */
  free: (x: number) => number
  /** Une liste gardée d'une image à l'autre, libre d'usage. */
  memory: number[]
}

export type WaveDraw = (frame: WaveFrame) => void

const BAR = 3
const STEP = 5

const bar = ({ context, height, free }: WaveFrame, x: number, size: number) => {
  // Une ligne rapetisse à l'approche du curseur : jamais coupée en deux.
  const room = Math.min(1, (free(x + BAR / 2) - BAR / 2) / STEP)
  if (room <= 0) return
  const tall = Math.max(BAR, Math.min(1, size) * height) * room
  const wide = Math.min(BAR, tall)
  context.beginPath()
  context.roundRect(x + (BAR - wide) / 2, (height - tall) / 2, wide, tall, wide / 2)
  context.fill()
}

/** Des emplacements fixes, centrés. `away` va de 0 au centre à 1 au bord. */
const places = (width: number, step: number, size: number, draw: (i: number, x: number, away: number) => void) => {
  const count = Math.floor((width + step - size) / step)
  const left = (width - count * step + step - size) / 2
  for (let i = 0; i < count; i++) draw(i, left + i * step, Math.abs(i - (count - 1) / 2) / (count / 2))
}

const messageBars = (frame: WaveFrame, message: readonly number[], size: (peak: number, i: number) => number) => {
  const volumes = resample(message, Math.floor((frame.width + STEP - BAR) / STEP))
  places(frame.width, STEP, BAR, (i, x) => bar(frame, x, size(volumes[i], i)))
}

/** Des lignes fixes qui montent et descendent, en partant du centre. */
const bars: WaveDraw = (frame) => {
  const { width, time, passed, voice, peaks, message, calm, memory } = frame
  if (message) {
    // Le dessin du message reste lisible ; la voix le fait danser par-dessus.
    const strength = calm ? 0 : Math.sqrt(voice)
    return messageBars(frame, message, (peak, i) => {
      const dance = 0.5 + 0.5 * Math.sin(time / (55 + ((i * 37) % 40)) + i * 2.4)
      return peak * (1 - 0.45 * strength) + 0.5 * strength * dance
    })
  }
  places(width, STEP, BAR, (i, x, away) => {
    // Le son part du centre : plus une ligne est loin, plus elle répond tard.
    const late = calm ? 0 : Math.round(away * 5)
    // Chaque ligne a son propre rythme : voisines, elles ne bougent jamais ensemble.
    const dance = calm ? 0.7 : 0.6 + 0.4 * Math.sin(time / (55 + ((i * 37) % 40)) + i * 2.4)
    // La racine donne de l'ampleur aux voix douces.
    const target = Math.sqrt(peaks[peaks.length - 1 - late] ?? 0) * dance * (1 - 0.45 * away * away)
    const current = memory[i] ?? 0
    // Monte vite, redescend plus doucement.
    memory[i] = current + (target - current) * (1 - Math.exp(-passed / (target > current ? 35 : 150)))
    bar(frame, x, memory[i])
  })
}

/** L'historique de la voix défile de droite à gauche. */
const scroll: WaveDraw = (frame) => {
  const { context, width, elapsed, peaks, message, calm } = frame
  // À la lecture, la position avance sur le message : il ne doit pas glisser sous le doigt.
  if (message) return messageBars(frame, message, (peak) => peak)
  // Entre deux relevés, l'onde glisse d'une fraction de ligne. En mouvement réduit, elle avance par crans.
  const shift = calm ? 1 : Math.min(1, Math.max(0, elapsed / SAMPLE - peaks.length + 1))
  for (let i = 0; i * STEP < width + STEP; i++) {
    const peak = peaks[peaks.length - 1 - i]
    const age = i + shift
    const grow = calm ? 1 : 1 - (1 - Math.min(1, age / 4)) ** 3
    context.globalAlpha = peak === undefined ? 0.25 : 1
    bar(frame, width - BAR - (age - 1) * STEP, (peak ?? 0) * grow)
  }
}

/** Trois courbes souples qui ondulent, plates en silence. */
const line: WaveDraw = ({ context, width, height, time, voice, message, calm, free }) => {
  const clock = calm ? 0 : time
  const volumes = message ? resample(message, Math.max(2, Math.round(width / 10))) : null
  /** L'ampleur à cet endroit : celle du message, ou celle de la voix du moment. */
  const reach = (at: number) => {
    const edge = Math.sin(Math.PI * at)
    if (!volumes) return Math.sqrt(voice) * edge ** 2
    const place = at * (volumes.length - 1)
    const from = Math.floor(place)
    const volume = volumes[from] + ((volumes[from + 1] ?? 0) - volumes[from]) * (place - from)
    return Math.min(1, volume * (1 + 0.5 * voice)) * Math.sqrt(edge)
  }
  context.lineWidth = 2
  context.lineCap = 'round'
  for (const [size, speed, turns, alpha] of [
    [1, 130, 2.5, 1],
    [0.7, -170, 3.5, 0.5],
    [0.45, 210, 5, 0.3],
  ]) {
    context.globalAlpha = alpha
    context.beginPath()
    for (let x = 1; x <= width - 1; x += 2) {
      const at = x / width
      // Les courbes se rejoignent au curseur, au lieu d'être tranchées.
      const tall = reach(at) * size * (height / 2 - 1) * Math.min(1, Math.max(0, free(x)) / 12)
      context.lineTo(x, height / 2 + tall * Math.sin(at * turns * (message ? 3 : 1) * Math.PI * 2 - clock / speed))
    }
    context.stroke()
  }
}

/** Des points qui sautent l'un après l'autre. */
const dots: WaveDraw = ({ context, width, height, time, voice, message, calm, free }) => {
  if (message) {
    // Plus un moment est fort, plus son point est gros.
    const volumes = resample(message, Math.floor((width + 1) / 9))
    return places(width, 9, 8, (i, x) => {
      const hop = calm ? 0 : Math.sqrt(voice) * Math.sin(time / 110 - i * 0.7)
      const radius = Math.min(1.5 + volumes[i] * 2.5, free(x + 4))
      if (radius <= 0) return
      context.beginPath()
      context.arc(x + 4, height / 2 - hop * (height / 2 - 5), radius, 0, Math.PI * 2)
      context.fill()
    })
  }
  places(width, 10, 5, (i, x) => {
    const hop = calm ? 0.5 : Math.max(0, Math.sin(time / 110 - i * 0.7))
    const strength = Math.sqrt(voice)
    context.globalAlpha = 0.45 + 0.55 * Math.min(1, strength * hop * 1.5)
    context.beginPath()
    context.arc(x + 2.5, height / 2 + strength * (height / 2 - 3) * (calm ? 0 : 0.5 - hop), 2.5, 0, Math.PI * 2)
    context.fill()
  })
}

const ring = (context: CanvasRenderingContext2D, x: number, y: number, radius: number) => {
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
}

/** Un disque qui gonfle avec la voix, et des cercles qui s'en éloignent comme un sonar. */
const circles: WaveDraw = ({ context, width, height, time, elapsed, voice, peaks, message, calm, free }) => {
  const middle = height / 2
  context.lineWidth = 1.5
  if (message) {
    // Une chaîne de cercles : plus un moment est fort, plus le sien est grand.
    const most = middle - 3
    const step = 14
    const volumes = resample(message, Math.floor((width + step - most * 2 - 2) / step))
    return places(width, step, most * 2 + 2, (i, x) => {
      const pulse = calm ? 0 : 0.35 * Math.sqrt(voice) * Math.sin(time / 90 - i * 0.9)
      const radius = Math.min(most, (2 + volumes[i] * (most - 3)) * (1 + pulse), free(x + most + 1) - 1)
      if (radius <= 0) return
      ring(context, x + most + 1, middle, radius)
      context.stroke()
    })
  }
  const core = 3 + Math.sqrt(voice) * (middle - 5)
  ring(context, width / 2, middle, core)
  context.fill()
  if (calm) return
  // Chaque cercle porte le volume du moment où il est parti du centre.
  const gap = 14
  const speed = 6
  for (let radius = ((elapsed / SAMPLE) * speed) % gap; radius < width / 2; radius += gap) {
    if (radius < core + 2) continue
    context.globalAlpha = Math.sqrt(peaks[peaks.length - 1 - Math.round(radius / speed)] ?? 0) * (1 - radius / (width / 2))
    ring(context, width / 2, middle, radius)
    context.stroke()
  }
}

export const waves = { bars, scroll, line, dots, circles }

export type WaveName = keyof typeof waves

/** Prépare le canvas à sa taille réelle, puis dessine une image. */
export function paint(element: HTMLCanvasElement, wave: WaveName | WaveDraw, frame: Omit<WaveFrame, 'context' | 'width' | 'height'>) {
  const context = element.getContext('2d')!
  const { clientWidth: width, clientHeight: height } = element
  const ratio = window.devicePixelRatio || 1
  if (element.width !== Math.round(width * ratio) || element.height !== Math.round(height * ratio)) {
    element.width = Math.round(width * ratio)
    element.height = Math.round(height * ratio)
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.globalAlpha = 1
  context.clearRect(0, 0, width, height)
  context.fillStyle = context.strokeStyle = getComputedStyle(element).color
  // Ce qu'une animation change (épaisseur, découpe…) ne doit pas déborder sur l'image suivante.
  context.save()
  ;(typeof wave === 'string' ? waves[wave] : wave)({ ...frame, context, width, height })
  context.restore()
  return { context, width, height }
}
