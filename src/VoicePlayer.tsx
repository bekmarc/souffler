'use client'

import { useEffect, useRef, useState } from 'react'
import type { PointerEvent, ReactElement } from 'react'
import { Icons, defaultIcons } from './icons'
import { englishLabels } from './labels'
import { leaveTurn, refresh, takeTurn } from './playback'
import { SAMPLE, formatTime } from './recorder'
import type { LookProps } from './shared'
import './styles.css'
import { useSwap } from './swap'
import { paint } from './waves'
import type { WaveDraw, WaveName } from './waves'

/** The playback cursor: a dot, a line, a ring, or nothing. */
export type CursorName = 'dot' | 'line' | 'ring' | 'none'

export type VoicePlayerProps = LookProps & {
  /** An address, or the file itself. */
  src: string | Blob
  /** In milliseconds. Save it with the message: WebM files do not always contain it. */
  duration: number
  /** The volumes given by the recording. Without them, the wave is flat. */
  peaks?: number[]
  /** The drawing of the wave, animated while playing: a name, or your own function. */
  wave?: WaveName | WaveDraw
  /** What people drag on the wave: a name, or your own element. Even with `none`, the wave can be dragged. */
  cursor?: CursorName | ReactElement
  /** Who is talking, for example. Read by screen readers. */
  label?: string
}

const NONE: number[] = []
const RATES = [1, 1.5, 2]
/** Margin at both ends of the wave, so that the cursor is never cut. */
const KNOB = 6
/** Empty space on each side of the cursor. */
const GAP = 2

export function VoicePlayer({ src, duration, peaks = NONE, wave: chosenWave = 'bars', cursor: chosenCursor = 'dot', label, labels = englishLabels, icons, className, classNames = {}, unstyled = false, style }: VoicePlayerProps) {
  const [wave, waveSwapping] = useSwap(chosenWave, typeof chosenWave === 'string' ? chosenWave : 'custom')
  const [cursor, cursorSwapping] = useSwap(chosenCursor, typeof chosenCursor === 'string' ? chosenCursor : 'custom')
  const root = useRef<HTMLDivElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  const [pause] = useState(() => () => audio.current?.pause())
  const [isPlaying, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const [rate, setRate] = useState(1)
  const canvas = useRef<HTMLCanvasElement>(null)
  const knob = useRef<HTMLSpanElement>(null)
  const seen = useRef(0)
  /** While dragging: the place under the finger, and whether to resume playing afterwards. */
  const held = useRef<{ at: number; resume: boolean } | null>(null)
  const motion = useRef({ voice: 0, before: 0, clock: 0, memory: [] as number[] })
  const seconds = Math.max(duration / 1000, 0.1)
  // A very short message lasts “0:01”, not “0:00”.
  const total = formatTime(Math.max(1000, duration))

  const position = () => held.current?.at ?? audio.current!.currentTime

  // Progress is written to the DOM: the component does not render while playing.
  const show = (at: number) => {
    // Stopped within the first second, “0:00” would look like an empty message: show its duration.
    const resting = audio.current!.paused && !held.current && at < 1
    if (time.current) time.current.textContent = resting ? total : formatTime(at * 1000)
    if (slider.current) slider.current.value = String(at)
  }
  // Kept apart: updated while playing, it would make the screen reader talk over the message.
  const describe = (at: number) => slider.current?.setAttribute('aria-valuetext', labels.position(formatTime(at * 1000), total))

  useEffect(() => {
    const element = audio.current!
    const url = typeof src === 'string' ? src : URL.createObjectURL(src)
    element.src = url
    setFailed(false)
    return () => {
      element.pause()
      element.removeAttribute('src')
      leaveTurn(pause)
      if (url !== src) URL.revokeObjectURL(url)
    }
  }, [src, pause])

  /** Draws the present moment. Returns `true` as long as the wave is still moving. */
  const drawWave = (time: number) => {
    const element = audio.current!
    const at = position() * 1000
    const now = at / SAMPLE
    const { before, memory } = motion.current
    // Under the finger, the wave settles: the person is aiming, not listening.
    const playing = !element.paused && !held.current
    const passed = Math.max(0, time - before)
    const level = playing ? (peaks[Math.floor(now)] ?? 0) : 0
    // The clock of the wave only runs while listening. Capped: after a rest, it resumes without a jump.
    const clock = motion.current.clock + (playing ? Math.min(passed, 100) * element.playbackRate : 0)
    let voice = motion.current.voice + (level - motion.current.voice) * (1 - Math.exp(-passed / (level > motion.current.voice ? 40 : held.current ? 30 : 150)))
    const moving = !element.paused || voice > 0.005
    if (!moving) voice = 0
    motion.current = { voice, before: time, clock, memory }

    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const progress = Math.min(1, at / 1000 / seconds)
    const x = KNOB + (canvas.current!.clientWidth - KNOB * 2) * progress
    if (knob.current) knob.current.style.translate = `calc(${x}px - 50%) -50%`
    const half = knob.current?.offsetWidth ? knob.current.offsetWidth / 2 + GAP : 0
    const free = (place: number) => (half ? Math.abs(place - x) - half : Infinity)
    const { context, width, height } = paint(canvas.current!, wave, { time: clock, passed: moving ? passed : Infinity, elapsed: at, voice, peaks: peaks.slice(0, Math.ceil(now)), message: peaks, calm, free, memory })
    // What is left to hear is paler, but keeps at least 3:1 contrast with the background to stay visible.
    const played = progress === 0 ? 0 : progress === 1 ? width : x
    context.save()
    context.beginPath()
    context.rect(played, 0, width - played, height)
    context.clip()
    context.globalCompositeOperation = 'destination-in'
    context.globalAlpha = 0.55
    context.fillRect(0, 0, width, height)
    context.restore()
    // For continuous waves, which cannot make room by themselves.
    if (half) context.clearRect(x - half, 0, half * 2, height)
    return moving
  }

  // Always the latest version, for listeners added only once.
  const latest = useRef(drawWave)
  useEffect(() => {
    latest.current = drawWave
  })

  useEffect(() => {
    const element = canvas.current!
    const redraw = () => void latest.current(performance.now())
    const observer = new ResizeObserver(redraw)
    observer.observe(element)
    // A canvas does not follow the theme. Its colour has a very short transition, which tells us when it changes.
    element.addEventListener('transitionend', redraw)
    return () => {
      observer.disconnect()
      element.removeEventListener('transitionend', redraw)
    }
  }, [])

  // At rest, a single image. While playing, one per frame, until the wave settles.
  useEffect(() => {
    let frame = 0
    const draw = (time: number) => {
      if (isPlaying) show(position())
      if (latest.current(time) || isPlaying) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [isPlaying, peaks, wave, cursor])

  const toggle = () => {
    const element = audio.current!
    if (!element.paused) return element.pause()
    // One message at a time, as in every messaging app.
    takeTurn(pause)
    seen.current = refresh(element, seen.current)
    element.playbackRate = rate
    // A pause right after playing rejects the promise: that is not a failure.
    element.play().catch((reason: unknown) => {
      if (!(reason instanceof DOMException && reason.name === 'AbortError')) setFailed(true)
    })
  }

  const goTo = (at: number) => {
    audio.current!.currentTime = at
    show(at)
    describe(at)
    if (audio.current!.paused) drawWave(performance.now())
  }

  // The gesture is handmade: on iPhone, a native slider can only be grabbed exactly on its thumb.
  const slide = (event: PointerEvent<HTMLDivElement>) => {
    if (!held.current) return
    const box = event.currentTarget.getBoundingClientRect()
    held.current.at = Math.min(1, Math.max(0, (event.clientX - box.left - KNOB) / (box.width - KNOB * 2))) * seconds
    show(held.current.at)
    if (audio.current!.paused) drawWave(performance.now())
  }
  const grab = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return
    const element = audio.current!
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.dataset.held = 'true'
    held.current = { at: element.currentTime, resume: !element.paused }
    // The sound would carry on away from the finger: mute it during the gesture.
    element.muted = true
    slide(event)
  }
  const drop = (event: PointerEvent<HTMLDivElement>, keep: boolean) => {
    if (!held.current) return
    const { at, resume } = held.current
    held.current = null
    delete event.currentTarget.dataset.held
    const element = audio.current!
    element.muted = false
    goTo(keep ? at : element.currentTime)
    // The message may have ended, muted, during the drag.
    if (resume && element.paused) toggle()
    // The arrow keys take over from here. The outline waits until they are used:
    // after some text was typed, the browser would show it even with a mouse.
    if (slider.current) slider.current.dataset.pointer = ''
    slider.current?.focus({ preventScroll: true })
  }

  const changeRate = () => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length]
    setRate(next)
    audio.current!.playbackRate = next
  }

  return (
    <div ref={root} role="group" aria-label={label ?? labels.message} data-voice-player="" data-playing={isPlaying} data-voice-unstyled={unstyled ? '' : undefined} className={className} style={style}>
      <audio
        ref={audio}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false)
          leaveTurn(pause)
          show(position())
          describe(audio.current!.currentTime)
        }}
        onEnded={() => {
          if (held.current) return
          audio.current!.currentTime = 0
          show(0)
          describe(0)
        }}
        onError={() => setFailed(true)}
      />
      <button type="button" onClick={toggle} aria-label={isPlaying ? labels.pause : labels.play} title={isPlaying ? labels.pause : labels.play} data-voice-play="" className={classNames.play}>
        <Icons all={{ ...defaultIcons, ...icons }} names={['play', 'pause']} show={isPlaying ? 'pause' : 'play'} />
      </button>
      <div data-voice-track="" onPointerDown={grab} onPointerMove={slide} onPointerUp={(event) => drop(event, true)} onPointerCancel={(event) => drop(event, false)}>
        <canvas ref={canvas} data-swapping={waveSwapping} aria-hidden="true" className={classNames.wave} />
        <span ref={knob} data-voice-knob={typeof cursor === 'string' ? cursor : 'custom'} data-swapping={cursorSwapping || cursor === 'none'} aria-hidden="true" className={classNames.cursor}>
          {typeof cursor === 'string' ? null : cursor}
        </span>
        {/* A real slider, invisible: it provides the arrow keys, and the setting for screen readers. */}
        <input
          ref={slider}
          type="range"
          min={0}
          max={seconds}
          step={0.1}
          defaultValue={0}
          aria-label={labels.seek}
          aria-valuetext={labels.position(formatTime(0), total)}
          onInput={(event) => goTo(Number(event.currentTarget.value))}
          onKeyDown={(event) => delete event.currentTarget.dataset.pointer}
          onBlur={(event) => delete event.currentTarget.dataset.pointer}
        />
      </div>
      <span ref={time} data-voice-time="" className={classNames.time}>
        {total}
      </span>
      <button type="button" onClick={changeRate} aria-label={`${labels.speed} ${labels.rate(rate)}`} title={labels.speed} data-voice-rate="" className={classNames.rate}>
        {/* All the speeds are stacked: click as fast as you like, the animation follows without jumping. */}
        <span data-voice-rates="">
          {RATES.map((value) => (
            <span key={value} data-place={value === rate ? 'on' : value < rate ? 'above' : 'below'}>
              {labels.rate(value)}
            </span>
          ))}
        </span>
      </button>
      {failed ? (
        <span role="alert" data-voice-failed="" className={classNames.message}>
          {labels.playFailed}
        </span>
      ) : null}
    </div>
  )
}
