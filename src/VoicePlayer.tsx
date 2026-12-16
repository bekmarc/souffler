'use client'

import { useEffect, useRef, useState } from 'react'
import type { PointerEvent, ReactElement } from 'react'
import { Icons, PauseIcon, PlayIcon } from './icons'
import { englishLabels } from './labels'
import type { VoiceLabels } from './labels'
import { leaveTurn, refresh, takeTurn } from './playback'
import { SAMPLE, formatTime } from './recorder'
import './styles.css'
import { useSwap } from './swap'
import { paint } from './waves'
import type { WaveDraw, WaveName } from './waves'

/** Le repère de lecture : un rond, un trait, un anneau, ou rien. */
export type CursorName = 'dot' | 'line' | 'ring' | 'none'

export type VoicePlayerProps = {
  /** Une adresse, ou le fichier lui-même. */
  src: string | Blob
  /** En millisecondes. À garder avec le message : les fichiers WebM ne la donnent pas toujours. */
  duration: number
  /** Les volumes reçus avec l'enregistrement. Sans eux, l'onde est plate. */
  peaks?: number[]
  /** Le dessin de l'onde, animé pendant la lecture : un nom, ou ta propre fonction. */
  wave?: WaveName | WaveDraw
  /** Le repère à glisser sur l'onde : un nom, ou ton propre élément. Même avec `none`, on peut glisser. */
  cursor?: CursorName | ReactElement
  /** Qui parle, par exemple. Lu par les lecteurs d'écran. */
  label?: string
  labels?: VoiceLabels
  className?: string
}

const NONE: number[] = []
const ICONS = { play: <PlayIcon />, pause: <PauseIcon /> }
const RATES = [1, 1.5, 2]
/** Marge aux deux bouts de l'onde, pour que le curseur y reste entier. */
const KNOB = 6
/** Espace vide de chaque côté du curseur. */
const GAP = 2

export function VoicePlayer({ src, duration, peaks = NONE, wave: chosenWave = 'bars', cursor: chosenCursor = 'dot', label, labels = englishLabels, className }: VoicePlayerProps) {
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
  /** Pendant qu'on glisse : l'endroit sous le doigt, et s'il faudra reprendre la lecture. */
  const held = useRef<{ at: number; resume: boolean } | null>(null)
  const motion = useRef({ voice: 0, before: 0, clock: 0, memory: [] as number[] })
  const seconds = Math.max(duration / 1000, 0.1)
  // Un message très court dure « 0:01 », pas « 0:00 ».
  const total = formatTime(Math.max(1000, duration))

  const position = () => held.current?.at ?? audio.current!.currentTime

  // L'avancée est écrite dans le DOM : le composant ne se redessine pas pendant la lecture.
  const show = (at: number) => {
    // Arrêté dans la première seconde, « 0:00 » ferait croire à un message vide : on montre sa durée.
    const resting = audio.current!.paused && !held.current && at < 1
    if (time.current) time.current.textContent = resting ? total : formatTime(at * 1000)
    if (slider.current) slider.current.value = String(at)
  }
  // À part : mis à jour pendant la lecture, il ferait parler le lecteur d'écran par-dessus le message.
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

  /** Dessine l'instant présent. Rend `true` tant que l'onde bouge encore. */
  const drawWave = (time: number) => {
    const element = audio.current!
    const at = position() * 1000
    const now = at / SAMPLE
    const { before, memory } = motion.current
    // Sous le doigt, l'onde se pose : on vise un endroit, on n'écoute pas.
    const playing = !element.paused && !held.current
    const passed = Math.max(0, time - before)
    const level = playing ? (peaks[Math.floor(now)] ?? 0) : 0
    // L'horloge de l'onde n'avance qu'à l'écoute. Plafonnée : après un repos, elle reprend sans sauter.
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
    // Ce qui reste à écouter est pâli : 3 fois plus contrasté que le fond, au minimum, pour rester visible.
    const played = progress === 0 ? 0 : progress === 1 ? width : x
    context.save()
    context.beginPath()
    context.rect(played, 0, width - played, height)
    context.clip()
    context.globalCompositeOperation = 'destination-in'
    context.globalAlpha = 0.55
    context.fillRect(0, 0, width, height)
    context.restore()
    // Pour les ondes continues, qui ne savent pas s'écarter d'elles-mêmes.
    if (half) context.clearRect(x - half, 0, half * 2, height)
    return moving
  }

  // Toujours la dernière version, pour les écouteurs posés une seule fois.
  const latest = useRef(drawWave)
  useEffect(() => {
    latest.current = drawWave
  })

  useEffect(() => {
    const element = canvas.current!
    const redraw = () => void latest.current(performance.now())
    const observer = new ResizeObserver(redraw)
    observer.observe(element)
    // Un canvas ne suit pas le thème. Sa couleur a une transition très courte, qui prévient quand elle change.
    element.addEventListener('transitionend', redraw)
    return () => {
      observer.disconnect()
      element.removeEventListener('transitionend', redraw)
    }
  }, [])

  // Au repos, une seule image. En lecture, une par rafraîchissement, jusqu'à ce que l'onde se pose.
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
    // Un seul message à la fois, comme dans toutes les messageries.
    takeTurn(pause)
    seen.current = refresh(element, seen.current)
    element.playbackRate = rate
    // Une pause juste après la lecture rejette la promesse : ce n'est pas une panne.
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

  // Le geste est fait main : sur iPhone, un curseur natif ne se laisse prendre que pile dessus.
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
    // Le son continuerait ailleurs que sous le doigt : on le coupe le temps du geste.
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
    // Le message a pu se terminer, muet, pendant qu'on glissait.
    if (resume && element.paused) toggle()
    // Les flèches du clavier prennent la suite. Le contour, lui, attend qu'on s'en serve :
    // après un texte tapé, le navigateur l'afficherait même à la souris.
    if (slider.current) slider.current.dataset.pointer = ''
    slider.current?.focus({ preventScroll: true })
  }

  const changeRate = () => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length]
    setRate(next)
    audio.current!.playbackRate = next
  }

  return (
    <div ref={root} role="group" aria-label={label ?? labels.message} data-voice-player="" data-playing={isPlaying} className={className}>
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
      <button type="button" onClick={toggle} aria-label={isPlaying ? labels.pause : labels.play} title={isPlaying ? labels.pause : labels.play} data-voice-play="">
        <Icons all={ICONS} show={isPlaying ? 'pause' : 'play'} />
      </button>
      <div data-voice-track="" onPointerDown={grab} onPointerMove={slide} onPointerUp={(event) => drop(event, true)} onPointerCancel={(event) => drop(event, false)}>
        <canvas ref={canvas} data-swapping={waveSwapping} aria-hidden="true" />
        <span ref={knob} data-voice-knob={typeof cursor === 'string' ? cursor : 'custom'} data-swapping={cursorSwapping || cursor === 'none'} aria-hidden="true">
          {typeof cursor === 'string' ? null : cursor}
        </span>
        {/* Un vrai curseur, invisible : il donne les flèches du clavier et le réglage aux lecteurs d'écran. */}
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
      <span ref={time} data-voice-time="">
        {total}
      </span>
      <button type="button" onClick={changeRate} aria-label={`${labels.speed} ${labels.rate(rate)}`} title={labels.speed} data-voice-rate="">
        {/* Toutes les vitesses sont empilées : on peut cliquer vite, l'animation suit sans sauter. */}
        <span data-voice-rates="">
          {RATES.map((value) => (
            <span key={value} data-place={value === rate ? 'on' : value < rate ? 'above' : 'below'}>
              {labels.rate(value)}
            </span>
          ))}
        </span>
      </button>
      {failed ? (
        <span role="alert" data-voice-failed="">
          {labels.playFailed}
        </span>
      ) : null}
    </div>
  )
}
