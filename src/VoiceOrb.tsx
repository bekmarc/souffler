'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Icons, defaultIcons } from './icons'
import type { VoiceIcons } from './icons'
import { englishLabels } from './labels'
import { orbs } from './orbs'
import type { OrbName } from './orbs'
import { HOLD } from './recorder'
import type { Recording } from './recorder'
import { Feedback, LiveWave, RoundButton, VoiceTime, ignoreRepeat, useKeepFocus, useRecorder } from './shared'
import type { LookProps } from './shared'
import { createSpeaker } from './speaker'
import { primeSounds } from './sounds'
import './styles.css'
import { VoicePlayer } from './VoicePlayer'
import type { VoicePlayerProps } from './VoicePlayer'
import type { WaveDraw } from './waves'

export type VoiceOrbProps = LookProps & {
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
}

const ICONS: (keyof VoiceIcons)[] = ['microphone', 'send', 'stop', 'loading', 'speaker', 'play']

/** The orb for assistants: tap to talk, tap again to send. */
export function VoiceOrb({ onSend, reply = null, onReplyEnd, maxDuration = 300_000, reviewFirst = false, sounds = false, wave = 'blob', cursor, disabled = false, labels = englishLabels, icons, className, classNames = {}, unstyled = false, style }: VoiceOrbProps) {
  const allIcons = { ...defaultIcons, ...icons }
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
    sending: 'loading',
    loading: 'loading',
    speaking: 'speaker',
    blocked: 'play',
  }[view] as keyof VoiceIcons
  const hint = { idle: labels.tap, requesting: labels.requesting, recording: '', review: '', sending: labels.sending, loading: labels.speaking, speaking: labels.speaking, blocked: labels.playReply }[view]

  return (
    <div ref={root} role="group" aria-label={labels.recorder} data-voice-orb="" data-status={view} data-error={error !== null} data-voice-unstyled={unstyled ? '' : undefined} className={className} style={style} onKeyDown={ignoreRepeat} onClickCapture={sounds ? primeSounds : undefined}>
      {/* One button from start to end: focus and finger stay in the same place. */}
      <button type="button" aria-label={label} title={label} disabled={disabled} aria-disabled={view === 'requesting' || view === 'sending'} onClick={press} data-voice-sphere="" data-voice-focus="" className={classNames.orb}>
        <LiveWave
          source={view === 'speaking' ? speaker : recorder}
          wave={typeof wave === 'string' ? orbs[wave] : wave}
          kind={typeof wave === 'string' ? wave : 'custom'}
          className={classNames.wave}
          mode={view === 'recording' || view === 'speaking' ? 'voice' : view === 'sending' || view === 'loading' ? 'think' : 'still'}
        />
        <Icons all={allIcons} names={ICONS} show={icon} />
      </button>

      <div data-voice-foot="">
        {view === 'recording' ? (
          <>
            <VoiceTime recorder={recorder} className={classNames.time} />
            <RoundButton label={labels.discard} onClick={recorder.cancel} icon={allIcons.discard} className={classNames.discard} quiet />
          </>
        ) : view === 'review' && recording ? (
          <>
            <VoicePlayer cursor={cursor} src={recording.blob} duration={recording.duration} peaks={recording.peaks} labels={labels} icons={icons} className={classNames.player} classNames={classNames} />
            <RoundButton label={labels.discard} onClick={recorder.cancel} icon={allIcons.discard} className={classNames.discard} quiet />
          </>
        ) : (
          // Already said by the button and the announcements: no need to read it twice.
          <>
            <span key={hint} aria-hidden="true" data-voice-text="" className={classNames.hint}>
              {hint}
            </span>
            {view === 'speaking' ? <RoundButton label={labels.stopReply} onClick={speaker.interrupt} icon={allIcons.stop} className={classNames.stop} quiet /> : null}
          </>
        )}
      </div>
      {voice === 'failed' ? (
        <p role="alert" data-voice-message="" data-voice-text="" data-error="true" className={classNames.message}>
          {labels.playFailed}
        </p>
      ) : null}
      {/* While the assistant talks, nothing else is announced: both voices would overlap. */}
      <Feedback state={view === status ? state : { ...state, outcome: null }} labels={labels} className={classNames.message} />
    </div>
  )
}
