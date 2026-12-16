/* The wave animations. Each one is a plain function that draws one image:
   you can write your own and give it to `wave`. */

import { SAMPLE, resample } from './recorder'

export type WaveFrame = {
  /** Already cleared, at the right scale, and in the colour of the text (fill and stroke). */
  context: CanvasRenderingContext2D
  width: number
  height: number
  /** Animation clock, in milliseconds. In a player, it stops on pause and while the cursor is dragged. */
  time: number
  /** Milliseconds since the previous image. `Infinity` for a still image: go straight to the final state. */
  passed: number
  /** Time recorded, or position in the message, in milliseconds. It follows the finger: use `time` to animate. */
  elapsed: number
  /** Current volume, smoothed, from 0 to 1. */
  voice: number
  /** All the volumes from the start up to now. Read only. */
  peaks: readonly number[]
  /** When playing: the volumes of the whole message, to spread over the width. `null` while recording. */
  message: readonly number[] | null
  /** The person asked for less motion: follow the voice, without dancing or scrolling. */
  calm: boolean
  /** Room, in pixels, between `x` and the playback cursor: 0 or less under it, `Infinity` without a cursor. */
  free: (x: number) => number
  /** A list kept from one image to the next, yours to use. */
  memory: number[]
}

export type WaveDraw = (frame: WaveFrame) => void

const BAR = 3
const STEP = 5

const bar = ({ context, height, free }: WaveFrame, x: number, size: number) => {
  // A line gets smaller as it nears the cursor: never cut in half.
  const room = Math.min(1, (free(x + BAR / 2) - BAR / 2) / STEP)
  if (room <= 0) return
  const tall = Math.max(BAR, Math.min(1, size) * height) * room
  const wide = Math.min(BAR, tall)
  context.beginPath()
  context.roundRect(x + (BAR - wide) / 2, (height - tall) / 2, wide, tall, wide / 2)
  context.fill()
}

/** Fixed places, centred. `away` goes from 0 in the centre to 1 at the edge. */
const places = (width: number, step: number, size: number, draw: (i: number, x: number, away: number) => void) => {
  const count = Math.floor((width + step - size) / step)
  const left = (width - count * step + step - size) / 2
  for (let i = 0; i < count; i++) draw(i, left + i * step, Math.abs(i - (count - 1) / 2) / (count / 2))
}

const messageBars = (frame: WaveFrame, message: readonly number[], size: (peak: number, i: number) => number) => {
  const volumes = resample(message, Math.floor((frame.width + STEP - BAR) / STEP))
  places(frame.width, STEP, BAR, (i, x) => bar(frame, x, size(volumes[i], i)))
}

/** Fixed lines that rise and fall, starting from the centre. */
const bars: WaveDraw = (frame) => {
  const { width, time, passed, voice, peaks, message, calm, memory } = frame
  if (message) {
    // The drawing of the message stays readable; the voice makes it dance on top.
    const strength = calm ? 0 : Math.sqrt(voice)
    return messageBars(frame, message, (peak, i) => {
      const dance = 0.5 + 0.5 * Math.sin(time / (55 + ((i * 37) % 40)) + i * 2.4)
      return peak * (1 - 0.45 * strength) + 0.5 * strength * dance
    })
  }
  places(width, STEP, BAR, (i, x, away) => {
    // Sound starts from the centre: the further a line is, the later it answers.
    const late = calm ? 0 : Math.round(away * 5)
    // Each line has its own rhythm: neighbours never move together.
    const dance = calm ? 0.7 : 0.6 + 0.4 * Math.sin(time / (55 + ((i * 37) % 40)) + i * 2.4)
    // The square root gives quiet voices more reach.
    const target = Math.sqrt(peaks[peaks.length - 1 - late] ?? 0) * dance * (1 - 0.45 * away * away)
    const current = memory[i] ?? 0
    // Rises fast, falls more slowly.
    memory[i] = current + (target - current) * (1 - Math.exp(-passed / (target > current ? 35 : 150)))
    bar(frame, x, memory[i])
  })
}

/** The history of the voice scrolls from right to left. */
const scroll: WaveDraw = (frame) => {
  const { context, width, elapsed, peaks, message, calm } = frame
  // When playing, the position moves along the message: it must not slide under the finger.
  if (message) return messageBars(frame, message, (peak) => peak)
  // Between two measures, the wave slides by a fraction of a line. With reduced motion, it moves in steps.
  const shift = calm ? 1 : Math.min(1, Math.max(0, elapsed / SAMPLE - peaks.length + 1))
  for (let i = 0; i * STEP < width + STEP; i++) {
    const peak = peaks[peaks.length - 1 - i]
    const age = i + shift
    const grow = calm ? 1 : 1 - (1 - Math.min(1, age / 4)) ** 3
    context.globalAlpha = peak === undefined ? 0.25 : 1
    bar(frame, width - BAR - (age - 1) * STEP, (peak ?? 0) * grow)
  }
}

/** Three soft curves that ripple, flat in silence. */
const line: WaveDraw = ({ context, width, height, time, voice, message, calm, free }) => {
  const clock = calm ? 0 : time
  const volumes = message ? resample(message, Math.max(2, Math.round(width / 10))) : null
  /** The reach at this place: from the message, or from the current voice. */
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
      // The curves meet at the cursor, instead of being sliced.
      const tall = reach(at) * size * (height / 2 - 1) * Math.min(1, Math.max(0, free(x)) / 12)
      context.lineTo(x, height / 2 + tall * Math.sin(at * turns * (message ? 3 : 1) * Math.PI * 2 - clock / speed))
    }
    context.stroke()
  }
}

/** Dots that jump one after the other. */
const dots: WaveDraw = ({ context, width, height, time, voice, message, calm, free }) => {
  if (message) {
    // The louder the moment, the bigger its dot.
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

/** A disc that swells with the voice, and circles moving away from it like a sonar. */
const circles: WaveDraw = ({ context, width, height, time, elapsed, voice, peaks, message, calm, free }) => {
  const middle = height / 2
  context.lineWidth = 1.5
  if (message) {
    // A chain of circles: the louder the moment, the bigger its circle.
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
  // Each circle carries the volume of the moment it left the centre.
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

/** Prepares the canvas at its real size, then draws one image. */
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
  // What an animation changes (line width, clipping…) must not spill over to the next image.
  context.save()
  ;(typeof wave === 'string' ? waves[wave] : wave)({ ...frame, context, width, height })
  context.restore()
  return { context, width, height }
}
