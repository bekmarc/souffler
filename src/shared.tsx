'use client'

/* What the bar and the orb have in common. */

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import type { VoiceLabels } from './labels'
import { openMicrophone } from './microphone'
import { COUNTDOWN, createRecorder, formatTime } from './recorder'
import type { Recorder, RecorderState, Recording } from './recorder'
import { playSound } from './sounds'
import { useSwap } from './swap'
import { paint } from './waves'
import type { WaveDraw, WaveName } from './waves'

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** A held Enter key would click every button that gets the focus: stop, then send. */
export const ignoreRepeat = (event: KeyboardEvent) => {
  if (event.repeat && event.key === 'Enter' && event.target instanceof HTMLButtonElement) event.preventDefault()
}

type Settings = { onSend: (recording: Recording) => void | Promise<void>; maxDuration: number; reviewFirst: boolean; sounds: boolean }

/** The engine lives as long as the component; it always reads the latest props. */
export function useRecorder(settings: Settings) {
  const latest = useRef(settings)
  useIsomorphicLayoutEffect(() => {
    latest.current = settings
  })
  const [recorder] = useState(() =>
    createRecorder({
      openMicrophone: (onLost) => openMicrophone(onLost, latest.current.sounds),
      onSend: (recording) => latest.current.onSend(recording),
      maxDuration: () => latest.current.maxDuration,
      reviewFirst: () => latest.current.reviewFirst,
    }),
  )
  useEffect(() => recorder.destroy, [recorder])
  useEffect(() => {
    let before = recorder.getState()
    return recorder.subscribe(() => {
      const last = before
      const state = (before = recorder.getState())
      if (!latest.current.sounds) return
      if (state.error && state.error !== last.error) void playSound('error')
      else if (state.outcome && state.outcome !== last.outcome) void playSound(state.outcome === 'sent' ? 'send' : 'discard')
      else if (state.status === 'review' && last.status === 'recording')
        // Letting go passes through here right before sending: no sound for a moment no one sees.
        queueMicrotask(() => recorder.getState().status === 'review' && void playSound('stop'))
    })
  }, [recorder])
  return { recorder, state: useSyncExternalStore(recorder.subscribe, recorder.getState, recorder.getState) }
}

/** The messages: problems on screen, and every step to screen readers. */
export function Feedback({ state: { status, error, silent, ending, outcome }, labels }: { state: RecorderState; labels: VoiceLabels }) {
  const message = error ? labels.errors[error] : silent ? labels.silent : null
  // The text stays while its space closes, otherwise it would go blank at once.
  const [shown, setShown] = useState(message)
  if (message !== null && message !== shown) setShown(message)
  const announcement = {
    idle: outcome ? labels[outcome] : '',
    requesting: labels.requesting,
    recording: ending ? labels.ending : silent ? labels.silent : labels.recording,
    review: labels.review,
    sending: labels.sending,
  }[status]
  return (
    <>
      <div data-voice-reveal="" data-open={message !== null} aria-hidden={message === null}>
        <div>
          <p role={error ? 'alert' : undefined} data-voice-message="" data-error={error !== null}>
            {shown}
          </p>
        </div>
      </div>
      {/* A single announced area, always there: one added already filled is not always read. */}
      <span role="status" data-voice-hidden="">
        {announcement}
      </span>
    </>
  )
}

/** When a button disappears under the focus, give it to the next one instead of losing it. */
export function useKeepFocus(root: RefObject<HTMLDivElement | null>, view: string) {
  const inside = useRef(false)
  useEffect(() => {
    const element = root.current!
    const enter = (event: FocusEvent) => {
      inside.current = (event.target as Element).matches('[data-voice-button]')
    }
    const leave = (event: FocusEvent) => {
      if (event.relatedTarget && !element.contains(event.relatedTarget as Node)) inside.current = false
    }
    element.addEventListener('focusin', enter)
    element.addEventListener('focusout', leave)
    return () => {
      element.removeEventListener('focusin', enter)
      element.removeEventListener('focusout', leave)
    }
  }, [root])
  useEffect(() => {
    const element = root.current!
    const active = document.activeElement
    if (inside.current && (active === document.body || active === null)) element.querySelector<HTMLElement>('[data-voice-focus]')?.focus()
  }, [root, view])
}

type RoundButtonProps = { label: string; icon: ReactNode; onClick: () => void; disabled?: boolean; busy?: boolean; quiet?: boolean; focus?: boolean }

export function RoundButton({ label, icon, onClick, disabled, busy, quiet, focus }: RoundButtonProps) {
  return (
    // While busy, the button keeps the focus: `disabled` would lose it.
    <button type="button" aria-label={label} title={label} disabled={disabled && !busy} aria-disabled={busy} onClick={busy ? undefined : onClick} data-voice-button="" data-quiet={quiet} data-voice-focus={focus ? '' : undefined}>
      {icon}
    </button>
  )
}

/** The time going by, then the countdown of the last ten seconds. */
export function Clock({ recorder, maxDuration }: { recorder: Recorder; maxDuration: number }) {
  const [, redraw] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => redraw((n) => n + 1), 200)
    return () => clearInterval(timer)
  }, [])
  const elapsed = recorder.elapsed()
  const left = maxDuration - elapsed
  const ending = maxDuration > COUNTDOWN && left <= COUNTDOWN
  return (
    <span data-voice-time="" data-ending={ending}>
      {ending ? `-${formatTime(Math.ceil(left / 1000) * 1000)}` : formatTime(elapsed)}
    </span>
  )
}

type LiveWaveProps = {
  /** Who is talking: the person, or the assistant. */
  source: Pick<Recorder, 'level' | 'elapsed' | 'peaks'>
  wave: WaveName | WaveDraw
  /** Its name: when it changes, one animation gives way to the other. */
  kind?: string
  /** `voice` follows the voice, `think` pulses while sending, `still` settles and then costs nothing. */
  mode: 'voice' | 'think' | 'still'
}

/** The animation. A canvas: it moves on every frame, without rendering React. */
export function LiveWave({ source, wave: chosen, kind = typeof chosen === 'string' ? chosen : 'custom', mode }: LiveWaveProps) {
  const [wave, swapping] = useSwap(chosen, kind)
  const canvas = useRef<HTMLCanvasElement>(null)
  // Kept from one mode to the next: the animation carries on without a jump.
  const motion = useRef({ wave, voice: 0, memory: [] as number[] })

  useEffect(() => {
    const element = canvas.current!
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let before = performance.now()
    let frame = 0

    const draw = (time: number) => {
      const now = motion.current
      if (now.wave !== wave) motion.current = { ...now, wave, memory: [] }
      const passed = Math.max(0, time - before)
      before = time
      const calm = reduced.matches
      const level = mode === 'voice' ? source.level() : mode === 'think' ? 0.2 + (calm ? 0 : 0.15 * Math.sin(time / 300)) : 0
      // Based on the time passed: same pace on every screen.
      const voice = now.voice + (level - now.voice) * (1 - Math.exp(-passed / (level > now.voice ? 40 : 250)))
      const moving = mode !== 'still' || voice > 0.005
      motion.current.voice = moving ? voice : 0
      const { memory } = motion.current
      paint(element, wave, { time, passed, elapsed: source.elapsed(), voice: motion.current.voice, peaks: source.peaks(), message: null, calm, free: () => Infinity, memory })
      frame = moving ? requestAnimationFrame(draw) : 0
    }
    frame = requestAnimationFrame(draw)

    // At rest, redraw only if the size or the theme changes.
    const redraw = () => {
      if (frame === 0) draw(performance.now())
    }
    const observer = new ResizeObserver(redraw)
    observer.observe(element)
    element.addEventListener('transitionend', redraw)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      element.removeEventListener('transitionend', redraw)
    }
  }, [source, wave, mode])

  return <canvas ref={canvas} data-voice-wave="" data-swapping={swapping} aria-hidden="true" />
}
