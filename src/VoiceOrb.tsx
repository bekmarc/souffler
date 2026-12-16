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
  /** Reçoit le message. Rends une promesse : le rond bat doucement jusqu'à sa fin, et garde le message si elle échoue. */
  onSend: (recording: Recording) => void | Promise<void>
  /** La voix de l'assistant : une adresse ou un fichier audio. Jouée dès qu'elle change ; toucher le rond l'interrompt. */
  reply?: string | Blob | null
  /** La réponse est finie, ou interrompue. */
  onReplyEnd?: () => void
  /** Millisecondes. À la fin, on fait réécouter ; rien ne part tout seul. */
  maxDuration?: number
  /** Faire réécouter avant d'envoyer. */
  reviewFirst?: boolean
  /** De petits sons au départ, à l'arrêt, à l'envoi et à l'annulation. */
  sounds?: boolean
  /** L'animation du rond : un nom, ou ta propre fonction de dessin. */
  wave?: OrbName | WaveDraw
  /** Le repère à glisser quand on réécoute, comme dans `VoicePlayer`. */
  cursor?: VoicePlayerProps['cursor']
  disabled?: boolean
  labels?: VoiceLabels
  className?: string
}

const ICONS = { microphone: <MicrophoneIcon />, send: <ArrowUpIcon />, stop: <StopIcon />, wait: <SpinnerIcon />, speaker: <SpeakerIcon />, play: <PlayIcon /> }

/** Le grand rond des assistants : on le touche pour parler, on le touche encore pour envoyer. */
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
    // La personne a déjà repris la parole : cette réponse arrive trop tard.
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
    // `start` n'attend pas : l'assistant se tait et le micro s'ouvre dans le même geste.
    speaker.interrupt()
    if (status === 'idle') void recorder.start(false)
    else if (status === 'review') void recorder.send()
    // Un double appui ne doit pas envoyer un message vide.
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
      {/* Un seul bouton du début à la fin : le focus et le doigt restent au même endroit. */}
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
          // Déjà dit par le bouton et les annonces : inutile de le lire deux fois.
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
      {/* Pendant que l'assistant parle, rien d'autre n'est annoncé : les deux voix se couvriraient. */}
      <Feedback state={view === status ? state : { ...state, outcome: null }} labels={labels} />
    </div>
  )
}
