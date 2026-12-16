'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowUpIcon, Icons, MicrophoneIcon, PlayIcon, SpeakerIcon, SpinnerIcon, StopIcon, TrashIcon } from './icons'
import { englishLabels } from './labels'
import type { VoiceLabels } from './labels'
import { orbs } from './orbs'
import type { OrbName } from './orbs'
import { HOLD } from './recorder'
import type { Recording } from './recorder'
import { Clock, Feedback, LiveWave, RoundButton, ignoreRepeat, useKeepFocus, useRecorder } from './shared'
import { createSpeaker } from './speaker'
import { primeSounds } from './sounds'
import './styles.css'
import { VoicePlayer } from './VoicePlayer'
import type { VoicePlayerProps } from './VoicePlayer'
import type { WaveDraw } from './waves'

export type VoiceOrbProps = {
  /** Receives the message. Return a promise: the orb pulses until it ends, and keeps the message if it fails. */
  onSend: (recording: Recording) => void | Promise<void>
  /** The voice of the assistant: an address or an audio file. Played as soon as it changes; a tap on the orb interrupts it. */
  reply?: string | Blob | null
  /** The reply is over, or was interrupted. */
  onReplyEnd?: () => void
  /** In milliseconds. At the end, the person listens again; nothing is sent on its own. */
  maxDuration?: number
  /** Listen again before sending. */
  reviewFirst?: boolean
  /** Small sounds when recording starts or stops, and when a message is sent or deleted. */
  sounds?: boolean
  /** The animation of the orb: a name, or your own drawing function. */
  wave?: OrbName | WaveDraw
  /** The cursor shown when listening again, as in `VoicePlayer`. */
  cursor?: VoicePlayerProps['cursor']
  disabled?: boolean
  labels?: VoiceLabels
  className?: string
}

const ICONS = { microphone: <MicrophoneIcon />, send: <ArrowUpIcon />, stop: <StopIcon />, wait: <SpinnerIcon />, speaker: <SpeakerIcon />, play: <PlayIcon /> }

/** The orb for assistants: tap to talk, tap again to send. */
export function VoiceOrb({ onSend, reply = null, onReplyEnd, maxDuration = 300_000, reviewFirst = false, sounds = false, wave = 'blob', cursor, disabled = false, labels = englishLabels, className }: VoiceOrbProps) {
  const { recorder, state } = useRecorder({ onSend, maxDuration, reviewFirst, sounds })
  const { status, error, recording } = state
  const latestEnd = useRef(onReplyEnd)
  useEffect(() => {
    latestEnd.current = onReplyEnd
  })
  const [speaker] = useState(() => createSpeaker(() => latestEnd.current?.()))
  const voice = useSyncExternalStore(speaker.subscribe, speaker.getStatus, speaker.getStatus)
  useEffect(() => speaker.destroy, [speaker])
  useEffect(() => {
    if (reply === null) return speaker.interrupt()
    // The person is already talking again: this reply comes too late.
    const { status } = recorder.getState()
    if (status === 'idle' || status === 'sending') speaker.play(reply)
    else latestEnd.current?.()
  }, [speaker, recorder, reply])

  const view = voice === 'idle' || voice === 'failed' ? status : voice
  const root = useRef<HTMLDivElement>(null)
  useKeepFocus(root, view)

  const press = () => {
    speaker.unlock()
    if (view === 'blocked') return speaker.retry()
    // `start` is not awaited: the assistant goes quiet and the microphone opens in the same gesture.
    speaker.interrupt()
    if (status === 'idle') void recorder.start(false)
    else if (status === 'review') void recorder.send()
    // A double tap must not send an empty message.
    else if (status === 'recording' && recorder.elapsed() >= HOLD) void (reviewFirst ? recorder.stop() : recorder.send())
  }

  const label = {
    idle: labels.record,
    requesting: labels.requesting,
    recording: reviewFirst ? labels.stop : labels.stopAndSend,
    review: error === 'send' ? labels.retry : labels.send,
    sending: labels.sending,
    loading: labels.interrupt,
    speaking: labels.interrupt,
    blocked: labels.playReply,
  }[view]
  const icon = {
    idle: 'microphone',
    requesting: 'microphone',
    recording: reviewFirst ? 'stop' : 'send',
    review: 'send',
    sending: 'wait',
    loading: 'wait',
    speaking: 'speaker',
    blocked: 'play',
  }[view]
  const hint = { idle: labels.tap, requesting: labels.requesting, recording: '', review: '', sending: labels.sending, loading: labels.speaking, speaking: labels.speaking, blocked: labels.playReply }[view]

  return (
    <div ref={root} role="group" aria-label={labels.recorder} data-voice-orb="" data-status={view} data-error={error !== null} className={className} onKeyDown={ignoreRepeat} onClickCapture={sounds ? primeSounds : undefined}>
      {/* One button from start to end: focus and finger stay in the same place. */}
      <button type="button" aria-label={label} title={label} disabled={disabled} aria-disabled={view === 'requesting' || view === 'sending'} onClick={press} data-voice-sphere="" data-voice-focus="">
        <LiveWave
          source={view === 'speaking' ? speaker : recorder}
          wave={typeof wave === 'string' ? orbs[wave] : wave}
          kind={typeof wave === 'string' ? wave : 'custom'}
          mode={view === 'recording' || view === 'speaking' ? 'voice' : view === 'sending' || view === 'loading' ? 'think' : 'still'}
        />
        <Icons all={ICONS} show={icon} />
      </button>

      <div data-voice-foot="">
        {view === 'recording' ? (
          <>
            <Clock recorder={recorder} maxDuration={maxDuration} />
            <RoundButton label={labels.discard} onClick={recorder.cancel} icon={<TrashIcon />} quiet />
          </>
        ) : view === 'review' && recording ? (
          <>
            <VoicePlayer cursor={cursor} src={recording.blob} duration={recording.duration} peaks={recording.peaks} labels={labels} />
            <RoundButton label={labels.discard} onClick={recorder.cancel} icon={<TrashIcon />} quiet />
          </>
        ) : (
          // Already said by the button and the announcements: no need to read it twice.
          <>
            <span key={hint} aria-hidden="true" data-voice-text="">
              {hint}
            </span>
            {view === 'speaking' ? <RoundButton label={labels.stopReply} onClick={speaker.interrupt} icon={<StopIcon />} quiet /> : null}
          </>
        )}
      </div>
      {voice === 'failed' ? (
        <p role="alert" data-voice-message="" data-voice-text="" data-error="true">
          {labels.playFailed}
        </p>
      ) : null}
      {/* While the assistant talks, nothing else is announced: both voices would overlap. */}
      <Feedback state={view === status ? state : { ...state, outcome: null }} labels={labels} />
    </div>
  )
}
