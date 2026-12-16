'use client'

/* Ce que la barre et le rond ont en commun. */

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

/** Entrée gardée enfoncée cliquerait sur chaque bouton qui reçoit le focus : arrêter, puis envoyer. */
export const ignoreRepeat = (event: KeyboardEvent) => {
  if (event.repeat && event.key === 'Enter' && event.target instanceof HTMLButtonElement) event.preventDefault()
}

type Settings = { onSend: (recording: Recording) => void | Promise<void>; maxDuration: number; reviewFirst: boolean; sounds: boolean }

/** Le moteur vit aussi longtemps que le composant ; il lit toujours les dernières props. */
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
        // En relâchant, on passe par là juste avant l'envoi : pas de son pour un instant que personne ne voit.
        queueMicrotask(() => recorder.getState().status === 'review' && void playSound('stop'))
    })
  }, [recorder])
  return { recorder, state: useSyncExternalStore(recorder.subscribe, recorder.getState, recorder.getState) }
}

/** Les messages : les problèmes à l'écran, et chaque étape aux lecteurs d'écran. */
export function Feedback({ state: { status, error, silent, ending, outcome }, labels }: { state: RecorderState; labels: VoiceLabels }) {
  const message = error ? labels.errors[error] : silent ? labels.silent : null
  // Le texte reste pendant que la place se referme, sinon elle se vide d'un coup.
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
      {/* Une seule zone annoncée, toujours présente : une zone ajoutée déjà remplie n'est pas toujours lue. */}
      <span role="status" data-voice-hidden="">
        {announcement}
      </span>
    </>
  )
}

/** Quand un bouton disparaît sous le focus, on le donne au suivant au lieu de le perdre. */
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
    // Occupé, le bouton garde le focus : `disabled` le ferait perdre.
    <button type="button" aria-label={label} title={label} disabled={disabled && !busy} aria-disabled={busy} onClick={busy ? undefined : onClick} data-voice-button="" data-quiet={quiet} data-voice-focus={focus ? '' : undefined}>
      {icon}
    </button>
  )
}

/** Le temps qui passe, puis le compte à rebours des dix dernières secondes. */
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
  /** Qui parle : la personne, ou l'assistant. */
  source: Pick<Recorder, 'level' | 'elapsed' | 'peaks'>
  wave: WaveName | WaveDraw
  /** Son nom : quand il change, une animation laisse la place à l'autre. */
  kind?: string
  /** `voice` suit la voix, `think` bat doucement pendant l'envoi, `still` se pose puis ne consomme plus rien. */
  mode: 'voice' | 'think' | 'still'
}

/** L'animation. Un canvas : elle bouge à chaque image, sans redessiner React. */
export function LiveWave({ source, wave: chosen, kind = typeof chosen === 'string' ? chosen : 'custom', mode }: LiveWaveProps) {
  const [wave, swapping] = useSwap(chosen, kind)
  const canvas = useRef<HTMLCanvasElement>(null)
  // Gardé d'un mode à l'autre : l'animation enchaîne sans saut.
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
      // Calculé sur le temps écoulé : même allure sur tous les écrans.
      const voice = now.voice + (level - now.voice) * (1 - Math.exp(-passed / (level > now.voice ? 40 : 250)))
      const moving = mode !== 'still' || voice > 0.005
      motion.current.voice = moving ? voice : 0
      const { memory } = motion.current
      paint(element, wave, { time, passed, elapsed: source.elapsed(), voice: motion.current.voice, peaks: source.peaks(), message: null, calm, free: () => Infinity, memory })
      frame = moving ? requestAnimationFrame(draw) : 0
    }
    frame = requestAnimationFrame(draw)

    // Au repos, on redessine seulement si la taille ou le thème change.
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
