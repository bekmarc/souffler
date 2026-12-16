'use client'

import { useRef } from 'react'
import type { MouseEvent, PointerEvent, ReactNode } from 'react'
import { ChevronIcon, Icons, defaultIcons } from './icons'
import { englishLabels } from './labels'
import type { Recording } from './recorder'
import { Feedback, LiveWave, RoundButton, VoiceTime } from './shared'
import type { LookProps } from './shared'
import { playSound } from './sounds'
import './styles.css'
import { useVoiceRecorder } from './useVoiceRecorder'
import { VoicePlayer } from './VoicePlayer'
import type { VoicePlayerProps } from './VoicePlayer'
import type { WaveDraw, WaveName } from './waves'

export type VoiceRecorderProps = LookProps & {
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
}

/** Once a text is sent, the arrow turns back into a microphone under the finger: a double click must not record. */
const AFTER_TEXT = 500

export function VoiceRecorder({ onSend, children, onSendText, maxDuration = 300_000, reviewFirst = false, sounds = false, wave = 'bars', cursor, disabled = false, labels = englishLabels, icons, className, classNames = {}, unstyled = false, style }: VoiceRecorderProps) {
  const voice = useVoiceRecorder({ onSend, maxDuration, reviewFirst, sounds })
  const { status, held, armed, error, outcome, recording, recorder, rootProps, microphoneProps: gesture } = voice
  const live = status === 'requesting' || status === 'recording'
  const view = status === 'idle' ? 'idle' : live ? (held ? 'held' : 'locked') : 'review'
  const allIcons = { ...defaultIcons, ...icons }

  const sentAt = useRef(-Infinity)
  const writing = view === 'idle' && Boolean(onSendText)
  const sendText = {
    // The field keeps the focus: the phone keyboard stays open for what comes next.
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      sentAt.current = event.timeStamp
      if (onSendText) onSendText()
      if (sounds) void playSound('send')
      // With the keyboard, go back to the field: a second Enter would start the microphone.
      if (event.detail === 0) event.currentTarget.closest('[data-voice-recorder]')?.querySelector<HTMLElement>('[data-voice-idle] :is(input, textarea, [contenteditable])')?.focus()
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
    <div {...rootProps} role="group" aria-label={labels.recorder} data-voice-recorder="" data-view={view} data-armed={held && armed} data-error={error !== null} data-used={status !== 'idle' || outcome !== null || error !== null} data-voice-unstyled={unstyled ? '' : undefined} className={className} style={style}>
      <div data-voice-bar="" className={classNames.bar}>
        {/* The field stays mounted: text already typed is still there after the voice message. */}
        <div data-voice-idle="" hidden={view !== 'idle'}>
          {children}
        </div>

        {live ? (
          <>
            {held ? null : <RoundButton label={labels.discard} onClick={recorder.cancel} icon={allIcons.discard} className={classNames.discard} quiet />}
            <div data-voice-live="" className={classNames.live}>
              <span data-voice-dot="" data-on={status === 'recording'} />
              <VoiceTime recorder={recorder} className={classNames.time} />
              {held ? (
                <span key={armed ? 'lock' : 'cancel'} data-voice-hint="" className={classNames.hint}>
                  {armed ? null : <ChevronIcon />}
                  {armed ? labels.releaseToLock : labels.slideToCancel}
                </span>
              ) : (
                <LiveWave source={recorder} wave={wave} mode="voice" className={classNames.wave} />
              )}
            </div>
            {held ? null : <RoundButton label={labels.stop} onClick={recorder.stop} icon={allIcons.stop} className={classNames.stop} busy={status === 'requesting'} quiet focus />}
          </>
        ) : null}

        {view === 'review' && recording ? (
          <>
            <RoundButton label={labels.discard} onClick={recorder.cancel} icon={allIcons.discard} className={classNames.discard} disabled={status === 'sending'} quiet />
            <VoicePlayer cursor={cursor} src={recording.blob} duration={recording.duration} peaks={recording.peaks} wave={wave} labels={labels} icons={icons} className={classNames.player} classNames={classNames} />
          </>
        ) : null}

        {view === 'idle' || view === 'held' ? (
          <div data-voice-hold="">
            {held ? (
              <span data-voice-lock="" aria-hidden="true">
                {allIcons.lock}
                <ChevronIcon />
              </span>
            ) : null}
            <button key="microphone" type="button" aria-label={writing ? labels.send : labels.record} title={writing ? labels.send : labels.record} disabled={disabled} data-voice-button="" data-voice-microphone="" data-voice-focus="" className={writing ? classNames.send : classNames.microphone} {...(writing ? sendText : record)}>
              <Icons all={allIcons} names={['microphone', 'send', 'lock']} show={writing ? 'send' : held && armed ? 'lock' : 'microphone'} />
            </button>
          </div>
        ) : (
          <RoundButton
            key="send"
            label={status === 'sending' ? labels.sending : error === 'send' ? labels.retry : labels.send}
            onClick={recorder.send}
            icon={<Icons all={allIcons} names={['send', 'loading']} show={status === 'sending' ? 'loading' : 'send'} />}
            className={classNames.send}
            disabled={status === 'requesting'}
            busy={status === 'sending'}
            focus={view === 'review'}
          />
        )}
      </div>
      <Feedback state={voice} labels={labels} className={classNames.message} />
    </div>
  )
}
