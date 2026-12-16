'use client'

import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, MouseEvent, PointerEvent, Ref, RefObject } from 'react'
import { coolMicrophone, warmMicrophone } from './microphone'
import type { Recorder, Recording } from './recorder'
import { ignoreRepeat, useKeepFocus, useRecorder } from './shared'
import { playSound, primeSounds } from './sounds'

export type VoiceRecorderOptions = {
  /** Receives the message. Return a promise: the message is kept if it fails. */
  onSend: (recording: Recording) => void | Promise<void>
  /** In milliseconds. At the end, the person listens again; nothing is sent on its own. */
  maxDuration?: number
  /** Listen again before sending, even after holding the button. */
  reviewFirst?: boolean
  /** Small sounds when recording starts, locks or stops, and when a message is sent or deleted. */
  sounds?: boolean
}

/** Without it, a phone would scroll the page or select text under the finger. */
const HELD_STYLE: CSSProperties = { touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }

/** Everything `VoiceRecorder` does, without its look: bring your own buttons. */
export function useVoiceRecorder({ onSend, maxDuration = 300_000, reviewFirst = false, sounds = false }: VoiceRecorderOptions) {
  const { recorder, state } = useRecorder({ onSend, maxDuration, reviewFirst, sounds })
  const live = state.status === 'requesting' || state.status === 'recording'
  const held = live && !state.locked
  const root = useRef<HTMLDivElement>(null)
  useKeepFocus(root, live ? (held ? 'held' : 'locked') : state.status)
  const { armed, handlers } = useHoldGesture(recorder, root, sounds)
  const prime = sounds ? primeSounds : undefined

  return {
    ...state,
    /** A finger holds the button. Otherwise, recording is hands-free. */
    held,
    /** The finger is high enough: letting go locks. */
    armed: held && armed,
    /** Starts hands-free. `microphoneProps` already does it: only for a button without gestures. */
    start: () => void recorder.start(false),
    /** Stops and lets people listen again. */
    stop: () => void recorder.stop(),
    /** Sends the message, even while recording. After a failure, tries again. */
    send: () => void recorder.send(),
    /** Drops the message. */
    cancel: recorder.cancel,
    /** For `VoiceWave`, `VoiceTime` and `VoiceFeedback`. */
    recorder,
    /** For the element around your buttons: keeps the focus when a button gives way to another. `Ref`, not `RefObject`: React 18 and 19 disagree on the second. */
    rootProps: { ref: root as Ref<HTMLDivElement>, onKeyDown: ignoreRepeat, onPointerUpCapture: prime, onClickCapture: prime },
    /** For your microphone button: tap, hold, slide to cancel, slide up to lock, keyboard. Gets the focus back once the message is gone. */
    microphoneProps: { ...handlers, style: HELD_STYLE, 'data-voice-focus': '' },
  }
}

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

/** Tap to talk hands-free. Or hold to talk, slide to cancel, slide up to lock. */
function useHoldGesture(recorder: Recorder, root: RefObject<HTMLDivElement | null>, sounds: boolean) {
  /** The button under the finger: any button will do. */
  const button = useRef<HTMLButtonElement | null>(null)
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
      button.current?.style.setProperty('--voice-level', shown.toFixed(3))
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
  }, [recorder])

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
    const element = root.current ?? button.current
    element?.style.setProperty('--voice-drag-x', `${x}px`)
    element?.style.setProperty('--voice-drag-y', `${y}px`)
  }
  const end = () => {
    origin.current = null
    arm(false)
    drag(0, 0)
  }

  const handlers = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0 || !event.isPrimary) return
      // The button keeps the finger, even outside its box.
      event.currentTarget.setPointerCapture(event.pointerId)
      button.current = event.currentTarget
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
  return { armed, handlers }
}
