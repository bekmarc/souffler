/* The animations of the orb. Same rules as those of the wave, on a square. */

import type { WaveDraw, WaveFrame } from './waves'

/** The disc in the middle: the icon sits on it, so it never gets smaller than this. */
const disc = ({ context, width, height }: WaveFrame, radius: number) => {
  context.beginPath()
  context.arc(width / 2, height / 2, radius, 0, Math.PI * 2)
  context.fill()
}

/** A drop that changes shape, with two veils around it. */
const blob: WaveDraw = ({ context, width, height, time, voice, calm }) => {
  const strength = Math.sqrt(voice)
  const clock = calm ? 0 : time
  for (const [spread, speed, alpha] of [
    [1, 520, 0.14],
    [0.6, -430, 0.28],
    [0.2, 350, 1],
  ]) {
    const radius = width * (0.27 + strength * (0.02 + 0.09 * spread))
    const wobble = calm ? 0 : strength * (0.13 + 0.07 * spread)
    context.globalAlpha = alpha
    context.beginPath()
    for (let i = 0; i < 90; i++) {
      const angle = (i / 90) * Math.PI * 2
      // Three whole ripples per turn: the drop closes without a crease.
      const shape = 0.5 * Math.sin(angle * 3 + clock / speed) + 0.3 * Math.sin(angle * 5 - clock / (speed * 0.7)) + 0.2 * Math.sin(angle * 2 + clock / (speed * 0.5))
      const reach = radius * (1 + wobble * shape)
      context.lineTo(width / 2 + Math.cos(angle) * reach, height / 2 + Math.sin(angle) * reach)
    }
    context.closePath()
    context.fill()
  }
}

/** Rays all around, like a sun. */
const rays: WaveDraw = (frame) => {
  const { context, width, height, time, voice, calm } = frame
  const strength = Math.sqrt(voice)
  disc(frame, width * (0.26 + 0.02 * strength))
  context.lineWidth = 3
  context.lineCap = 'round'
  const count = 56
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2
    const dance = calm ? 0.6 : 0.5 + 0.5 * Math.sin(time / (70 + ((i * 37) % 50)) + i * 2.4)
    const from = width * 0.33
    const to = from + 1 + strength * dance * width * 0.15
    context.globalAlpha = 0.35 + 0.65 * strength
    context.beginPath()
    context.moveTo(width / 2 + Math.cos(angle) * from, height / 2 + Math.sin(angle) * from)
    context.lineTo(width / 2 + Math.cos(angle) * to, height / 2 + Math.sin(angle) * to)
    context.stroke()
  }
}

/** Circles moving away from the centre. */
const rings: WaveDraw = (frame) => {
  const { context, width, height, time, voice, calm } = frame
  const strength = Math.sqrt(voice)
  const core = width * (0.27 + 0.05 * strength)
  disc(frame, core)
  context.lineWidth = 2
  const gap = width * 0.065
  const shift = calm ? 0 : (time / 30) % gap
  for (let radius = core + shift; radius < width / 2 - 1; radius += gap) {
    context.globalAlpha = strength * (1 - radius / (width / 2)) * 1.6
    context.beginPath()
    context.arc(width / 2, height / 2, radius, 0, Math.PI * 2)
    context.stroke()
  }
}

export const orbs = { blob, rays, rings }

export type OrbName = keyof typeof orbs
