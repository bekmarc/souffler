'use client'

import { useEffect, useRef, useState } from 'react'
import type { MouseEvent, PointerEvent, ReactNode } from 'react'
import { ArrowUpIcon, ChevronIcon, Icons, LockIcon, MicrophoneIcon, SpinnerIcon, StopIcon, TrashIcon } from './icons'
import { englishLabels } from './labels'
import type { VoiceLabels } from './labels'
import type { Recorder, Recording } from './recorder'
import { Clock, Feedback, LiveWave, RoundButton, ignoreRepeat, useKeepFocus, useRecorder } from './shared'
import { coolMicrophone, warmMicrophone } from './microphone'
import { playSound, primeSounds } from './sounds'
import './styles.css'
import { VoicePlayer } from './VoicePlayer'
import type { VoicePlayerProps } from './VoicePlayer'
import type { WaveDraw, WaveName } from './waves'

export type VoiceRecorderProps = {
  /** Reçoit le message. Rends une promesse : le message est gardé si elle échoue. */
  onSend: (recording: Recording) => void | Promise<void>
  /** Ce qu'on voit au repos, à gauche du micro. Souvent le champ de texte. */
  children?: ReactNode
  /** À donner seulement quand la personne a écrit : le micro devient une flèche, qui envoie le texte. */
  onSendText?: (() => void) | null | false
  /** Millisecondes. À la fin, on fait réécouter ; rien ne part tout seul. */
  maxDuration?: number
  /** Faire réécouter même quand on relâche le bouton. */
  reviewFirst?: boolean
  /** De petits sons au départ, à l'arrêt, à l'envoi et à l'annulation, et un déclic quand on verrouille. */
  sounds?: boolean
  /** L'animation de l'onde : un nom, ou ta propre fonction de dessin. */
  wave?: WaveName | WaveDraw
  /** Le repère à glisser quand on réécoute, comme dans `VoicePlayer`. */
  cursor?: VoicePlayerProps['cursor']
  disabled?: boolean
  labels?: VoiceLabels
  className?: string
}

const SEND_ICONS = { send: <ArrowUpIcon />, wait: <SpinnerIcon /> }

const HOLD_ICONS = { record: <MicrophoneIcon />, send: <ArrowUpIcon />, lock: <LockIcon /> }
/** Après l'envoi d'un texte, la flèche redevient micro sous le doigt : un double clic ne doit pas enregistrer. */
const AFTER_TEXT = 500

/** Plus court, c'est un toucher : on enregistre quand le doigt se lève, en mains libres. Plus long, on maintient pour parler. */
const PRESS = 200
/** Un doigt qui glisse déjà veut annuler ou verrouiller : on n'attend pas la fin du délai. */
const MOVED = 12

const CANCEL_DISTANCE = 110
/** Un balayage vif annule aussi, même court. En pixels par milliseconde. */
const FLICK = 0.4
const FLICK_DISTANCE = 24
const LOCK_DISTANCE = 70
/** Il faut redescendre un peu pour quitter le cadenas : un doigt qui tremble ne le fait pas clignoter. */
const LOCK_SLACK = 16

/** Vers un côté sans action, le bouton résiste au lieu de rester figé : on sent que le geste est compris. */
const resist = (distance: number) => distance / (1.5 + distance / 20)

const vibrate = () => {
  if (typeof navigator.vibrate === 'function') navigator.vibrate(12)
}

export function VoiceRecorder({ onSend, children, onSendText, maxDuration = 300_000, reviewFirst = false, sounds = false, wave = 'bars', cursor, disabled = false, labels = englishLabels, className }: VoiceRecorderProps) {
  const { recorder, state } = useRecorder({ onSend, maxDuration, reviewFirst, sounds })
  const { status, locked, error, outcome, recording } = state
  const live = status === 'requesting' || status === 'recording'
  const held = live && !locked
  const view = status === 'idle' ? 'idle' : live ? (held ? 'held' : 'locked') : 'review'

  const root = useRef<HTMLDivElement>(null)
  useKeepFocus(root, view)
  const { armed, ...gesture } = useHoldGesture(recorder, root, sounds)
  const sentAt = useRef(-Infinity)
  const writing = view === 'idle' && Boolean(onSendText)
  const sendText = {
    // Le champ garde le focus : le clavier du téléphone reste ouvert pour la suite.
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
    onClick: (event: MouseEvent) => {
      sentAt.current = event.timeStamp
      if (onSendText) onSendText()
      if (sounds) void playSound('send')
      // Au clavier, on revient au champ : un deuxième Entrée lancerait le micro.
      if (event.detail === 0) root.current?.querySelector<HTMLElement>('[data-voice-idle] :is(input, textarea, [contenteditable])')?.focus()
    },
  }
  const record = {
    ...gesture,
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (event.timeStamp - sentAt.current > AFTER_TEXT) gesture.onPointerDown(event)
    },
    onMouseDown: (event: MouseEvent) => {
      if (event.timeStamp - sentAt.current <= AFTER_TEXT) event.preventDefault()
    },
  }

  return (
    <div ref={root} role="group" aria-label={labels.recorder} data-voice-recorder="" data-view={view} data-armed={held && armed} data-error={error !== null} data-used={status !== 'idle' || outcome !== null || error !== null} className={className} onKeyDown={ignoreRepeat} onPointerUpCapture={sounds ? primeSounds : undefined} onClickCapture={sounds ? primeSounds : undefined}>
      <div data-voice-bar="">
        {/* Le champ reste monté : un texte commencé est toujours là après le message vocal. */}
        <div data-voice-idle="" hidden={view !== 'idle'}>
          {children}
        </div>

        {live ? (
          <>
            {held ? null : <RoundButton label={labels.discard} onClick={recorder.cancel} icon={<TrashIcon />} quiet />}
            <div data-voice-live="">
              <span data-voice-dot="" data-on={status === 'recording'} />
              <Clock recorder={recorder} maxDuration={maxDuration} />
              {held ? (
                <span key={armed ? 'lock' : 'cancel'} data-voice-hint="">
                  {armed ? null : <ChevronIcon />}
                  {armed ? labels.releaseToLock : labels.slideToCancel}
                </span>
              ) : (
                <LiveWave source={recorder} wave={wave} mode="voice" />
              )}
            </div>
            {held ? null : <RoundButton label={labels.stop} onClick={recorder.stop} icon={<StopIcon />} busy={status === 'requesting'} quiet focus />}
          </>
        ) : null}

        {view === 'review' && recording ? (
          <>
            <RoundButton label={labels.discard} onClick={recorder.cancel} icon={<TrashIcon />} disabled={status === 'sending'} quiet />
            <VoicePlayer cursor={cursor} src={recording.blob} duration={recording.duration} peaks={recording.peaks} wave={wave} labels={labels} />
          </>
        ) : null}

        {view === 'idle' || view === 'held' ? (
          <div data-voice-hold="">
            {held ? (
              <span data-voice-lock="" aria-hidden="true">
                <LockIcon />
                <ChevronIcon />
              </span>
            ) : null}
            <button key="microphone" type="button" aria-label={writing ? labels.send : labels.record} title={writing ? labels.send : labels.record} disabled={disabled} data-voice-button="" data-voice-microphone="" data-voice-focus="" {...(writing ? sendText : record)}>
              <Icons all={HOLD_ICONS} show={writing ? 'send' : held && armed ? 'lock' : 'record'} />
            </button>
          </div>
        ) : (
          <RoundButton
            key="send"
            label={status === 'sending' ? labels.sending : error === 'send' ? labels.retry : labels.send}
            onClick={recorder.send}
            icon={<Icons all={SEND_ICONS} show={status === 'sending' ? 'wait' : 'send'} />}
            disabled={status === 'requesting'}
            busy={status === 'sending'}
            focus={view === 'review'}
          />
        )}
      </div>
      <Feedback state={state} labels={labels} />
    </div>
  )
}

/** Toucher pour parler en mains libres. Ou maintenir pour parler, glisser pour annuler, monter pour verrouiller. */
function useHoldGesture(recorder: Recorder, root: React.RefObject<HTMLDivElement | null>, sounds: boolean) {
  /** Le doigt est posé, mais on ne sait pas encore si c'est un toucher ou un maintien. */
  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null)
  const origin = useRef<{ x: number; y: number; rtl: boolean } | null>(null)
  /** Le bouton est dans le cadenas : lâcher verrouille. Avant, rien ne se décide à la place de la personne. */
  const [armed, setArmed] = useState(false)
  const isArmed = useRef(false)
  const arm = (next: boolean) => {
    if (next === isArmed.current) return
    isArmed.current = next
    setArmed(next)
    if (!next) return
    vibrate()
    if (sounds) void playSound('lock')
  }
  /** Le dernier tronçon du geste : sa vitesse dit l'intention, mieux que la moyenne. */
  const recent = useRef({ back: 0, time: 0, speed: 0 })

  // L'onde du bouton suit la voix. Écrite dans le DOM : React n'a pas à suivre à 60 images par seconde.
  useEffect(() => {
    let frame = 0
    let shown = 0
    let before = performance.now()
    const draw = () => {
      const time = performance.now()
      shown += (recorder.level() - shown) * (1 - Math.exp((before - time) / 60))
      before = time
      // Sur le bouton seul : posée sur la racine, elle ferait recalculer le style de tous ses enfants.
      root.current?.querySelector<HTMLElement>('[data-voice-microphone]')?.style.setProperty('--voice-level', shown.toFixed(3))
      frame = requestAnimationFrame(draw)
    }
    const follow = () => {
      cancelAnimationFrame(frame)
      if (recorder.getState().status === 'recording') draw()
    }
    const unsubscribe = recorder.subscribe(follow)
    follow()
    return () => {
      unsubscribe()
      cancelAnimationFrame(frame)
    }
  }, [recorder, root])

  /** Rend `true` si on attendait encore de savoir. */
  const stopWaiting = () => {
    if (waiting.current === null) return false
    clearTimeout(waiting.current)
    waiting.current = null
    return true
  }
  useEffect(
    () => () => {
      if (stopWaiting()) coolMicrophone()
    },
    [],
  )

  const drag = (x: number, y: number) => {
    root.current?.style.setProperty('--voice-drag-x', `${x}px`)
    root.current?.style.setProperty('--voice-drag-y', `${y}px`)
  }
  const end = () => {
    origin.current = null
    arm(false)
    drag(0, 0)
  }

  return {
    armed,
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0 || !event.isPrimary) return
      // Le bouton garde le doigt même quand il en sort.
      event.currentTarget.setPointerCapture(event.pointerId)
      drag(0, 0)
      origin.current = { x: event.clientX, y: event.clientY, rtl: getComputedStyle(event.currentTarget).direction === 'rtl' }
      recent.current = { back: 0, time: event.timeStamp, speed: 0 }
      stopWaiting()
      warmMicrophone()
      waiting.current = setTimeout(() => {
        waiting.current = null
        void recorder.start(true)
      }, PRESS)
    },
    onPointerMove(event: PointerEvent) {
      if (!origin.current) return
      const x = event.clientX - origin.current.x
      const y = event.clientY - origin.current.y
      if (waiting.current !== null) {
        if (Math.hypot(x, y) < MOVED) return
        stopWaiting()
        void recorder.start(true)
      }
      const toward = origin.current.rtl ? 1 : -1
      const back = x * toward
      const up = -y
      const passed = event.timeStamp - recent.current.time
      if (passed >= 30) recent.current = { back, time: event.timeStamp, speed: (back - recent.current.back) / passed }
      // Un seul geste à la fois : celui qui va le plus loin gagne.
      const cancelling = Math.abs(back) > Math.abs(up)
      arm(!cancelling && up >= LOCK_DISTANCE - (isArmed.current ? LOCK_SLACK : 0))
      if (cancelling) drag((back > 0 ? back : -resist(-back)) * toward, 0)
      else drag(0, isArmed.current ? -LOCK_DISTANCE : up > 0 ? -up : resist(-up))
      if (cancelling && back > CANCEL_DISTANCE) {
        vibrate()
        end()
        recorder.cancel()
      }
    },
    onPointerUp(event: PointerEvent) {
      if (!origin.current) return
      if (stopWaiting()) {
        end()
        void recorder.start(false)
        return
      }
      const back = (event.clientX - origin.current.x) * (origin.current.rtl ? 1 : -1)
      // Un doigt arrêté avant d'être levé n'a plus de vitesse.
      const flicked = back > FLICK_DISTANCE && recent.current.speed > FLICK && event.timeStamp - recent.current.time < 100
      const locking = isArmed.current
      end()
      if (locking) recorder.lock()
      else if (flicked) {
        vibrate()
        recorder.cancel()
      } else recorder.letGo()
    },
    // Le système reprend le doigt (notification, appel) : on garde l'enregistrement.
    onPointerCancel() {
      if (!origin.current) return
      end()
      if (stopWaiting()) coolMicrophone()
      else recorder.lock()
    },
    // Clavier et lecteur d'écran : pas de doigt posé, on démarre en mains libres.
    // `detail` vaut 0 quand le clic ne vient pas d'un pointeur.
    onClick(event: MouseEvent) {
      if (event.detail === 0) void recorder.start(false)
    },
    // Sur téléphone, un appui long ouvrirait le menu du navigateur.
    onContextMenu(event: { preventDefault: () => void }) {
      event.preventDefault()
    },
  }
}

