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
  /** Receives the message. Return a promise: the message is kept if it fails. */
  onSend: (recording: Recording) => void | Promise<void>
  /** What is shown next to the microphone at rest. Often the text field. */
  children?: ReactNode
  /** Give it only when there is some text: the microphone becomes an arrow that sends it. */
  onSendText?: (() => void) | null | false
  /** In milliseconds. At the end, the person listens again; nothing is sent on its own. */
  maxDuration?: number
  /** Listen again before sending, even after holding the button. */
  reviewFirst?: boolean
  /** Small sounds when recording starts, locks or stops, and when a message is sent or deleted. */
  sounds?: boolean
  /** The wave animation: a name, or your own drawing function. */
  wave?: WaveName | WaveDraw
  /** The cursor shown when listening again, as in `VoicePlayer`. */
  cursor?: VoicePlayerProps['cursor']
  disabled?: boolean
  labels?: VoiceLabels
  className?: string
}

const SEND_ICONS = { send: <ArrowUpIcon />, wait: <SpinnerIcon /> }

const HOLD_ICONS = { record: <MicrophoneIcon />, send: <ArrowUpIcon />, lock: <LockIcon /> }
/** Once a text is sent, the arrow turns back into a microphone under the finger: a double click must not record. */
const AFTER_TEXT = 500

/** Shorter, it is a tap: recording starts when the finger lifts, hands-free. Longer, the person holds to talk. */
const PRESS = 200
/** A finger that is already sliding wants to cancel or lock: no need to wait for the end of the delay. */
const MOVED = 12

const CANCEL_DISTANCE = 110
/** A quick flick cancels too, even a short one. In pixels per millisecond. */
const FLICK = 0.4
const FLICK_DISTANCE = 24
const LOCK_DISTANCE = 70
/** The finger has to go down a little to leave the lock: a shaky one does not make it blink. */
const LOCK_SLACK = 16

/** Towards a side with no action, the button resists instead of staying still: the gesture feels understood. */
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
    // The field keeps the focus: the phone keyboard stays open for what comes next.
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
    onClick: (event: MouseEvent) => {
      sentAt.current = event.timeStamp
      if (onSendText) onSendText()
      if (sounds) void playSound('send')
      // With the keyboard, go back to the field: a second Enter would start the microphone.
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
        {/* The field stays mounted: text already typed is still there after the voice message. */}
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

/** Tap to talk hands-free. Or hold to talk, slide to cancel, slide up to lock. */
function useHoldGesture(recorder: Recorder, root: React.RefObject<HTMLDivElement | null>, sounds: boolean) {
  /** The finger is down, but it is too early to tell a tap from a hold. */
  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null)
  const origin = useRef<{ x: number; y: number; rtl: boolean } | null>(null)
  /** The button is in the lock: letting go locks. Nothing is decided before the person lets go. */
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
  /** The last stretch of the gesture: its speed shows the intention better than the average. */
  const recent = useRef({ back: 0, time: 0, speed: 0 })

  // The ring of the button follows the voice. Written to the DOM: React does not have to keep up 60 times a second.
  useEffect(() => {
    let frame = 0
    let shown = 0
    let before = performance.now()
    const draw = () => {
      const time = performance.now()
      shown += (recorder.level() - shown) * (1 - Math.exp((before - time) / 60))
      before = time
      // On the button only: set on the root, it would make the browser restyle all its children.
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

  /** Returns `true` if it was still too early to tell. */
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
      // The button keeps the finger, even outside its box.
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
      // One gesture at a time: the one that goes furthest wins.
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
      // A finger that stopped before lifting has no speed left.
      const flicked = back > FLICK_DISTANCE && recent.current.speed > FLICK && event.timeStamp - recent.current.time < 100
      const locking = isArmed.current
      end()
      if (locking) recorder.lock()
      else if (flicked) {
        vibrate()
        recorder.cancel()
      } else recorder.letGo()
    },
    // The system takes the finger back (notification, call): keep the recording.
    onPointerCancel() {
      if (!origin.current) return
      end()
      if (stopWaiting()) coolMicrophone()
      else recorder.lock()
    },
    // Keyboard and screen reader: no finger down, so start hands-free.
    // `detail` is 0 when the click does not come from a pointer.
    onClick(event: MouseEvent) {
      if (event.detail === 0) void recorder.start(false)
    },
    // On a phone, a long press would open the browser menu.
    onContextMenu(event: { preventDefault: () => void }) {
      event.preventDefault()
    },
  }
}

