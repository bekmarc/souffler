import type { RecorderError } from './recorder'

export type VoiceLabels = {
  recorder: string
  record: string
  stop: string
  tap: string
  stopAndSend: string
  speaking: string
  interrupt: string
  stopReply: string
  playReply: string
  send: string
  retry: string
  discard: string
  slideToCancel: string
  releaseToLock: string
  silent: string
  requesting: string
  recording: string
  review: string
  sending: string
  sent: string
  discarded: string
  ending: string
  errors: Record<RecorderError, string>
  message: string
  play: string
  pause: string
  seek: string
  playFailed: string
  speed: string
  rate: (rate: number) => string
  position: (current: string, total: string) => string
}

export const englishLabels: VoiceLabels = {
  recorder: 'Voice message',
  record: 'Record a voice message',
  stop: 'Stop and listen',
  tap: 'Tap to talk',
  stopAndSend: 'Stop and send',
  speaking: 'Tap to interrupt',
  interrupt: 'Interrupt and talk',
  stopReply: 'Stop the reply',
  playReply: 'Play the reply',
  send: 'Send',
  retry: 'Try sending again',
  discard: 'Delete recording',
  slideToCancel: 'Slide to cancel',
  releaseToLock: 'Release to lock',
  silent: 'We can’t hear you. Check your microphone.',
  requesting: 'Waiting for the microphone',
  recording: 'Recording',
  review: 'Recording stopped. Listen, then send.',
  sending: 'Sending',
  sent: 'Message sent',
  discarded: 'Recording deleted',
  ending: 'Ten seconds left',
  errors: {
    denied: 'Microphone blocked. Allow it in your browser settings, then try again.',
    'no-microphone': 'No microphone found. Plug one in, then try again.',
    unsupported: 'This browser can’t record here. Open the page over HTTPS in a recent browser.',
    failed: 'Recording didn’t work. Another app may be using the microphone.',
    send: 'Not sent. Your message is saved here, try again.',
  },
  message: 'Voice message',
  play: 'Play',
  pause: 'Pause',
  seek: 'Position',
  playFailed: 'Can’t play this message.',
  speed: 'Speed',
  rate: (rate) => `${rate}×`,
  position: (current, total) => `${current} of ${total}`,
}

export const frenchLabels: VoiceLabels = {
  recorder: 'Message vocal',
  record: 'Enregistrer un message vocal',
  stop: 'Arrêter et réécouter',
  tap: 'Touche pour parler',
  stopAndSend: 'Arrêter et envoyer',
  speaking: 'Touche pour interrompre',
  interrupt: 'Interrompre et parler',
  stopReply: 'Arrêter la réponse',
  playReply: 'Écouter la réponse',
  send: 'Envoyer',
  retry: 'Renvoyer',
  discard: 'Supprimer l’enregistrement',
  slideToCancel: 'Glisse pour annuler',
  releaseToLock: 'Lâche pour verrouiller',
  silent: 'On ne t’entend pas. Vérifie ton micro.',
  requesting: 'En attente du micro',
  recording: 'Enregistrement en cours',
  review: 'Enregistrement arrêté. Réécoute, puis envoie.',
  sending: 'Envoi en cours',
  sent: 'Message envoyé',
  discarded: 'Enregistrement supprimé',
  ending: 'Plus que dix secondes',
  errors: {
    denied: 'Micro bloqué. Autorise-le dans les réglages du navigateur, puis réessaie.',
    'no-microphone': 'Aucun micro trouvé. Branches-en un, puis réessaie.',
    unsupported: 'Impossible d’enregistrer ici. Ouvre la page en HTTPS, dans un navigateur récent.',
    failed: 'L’enregistrement n’a pas marché. Une autre application utilise peut-être le micro.',
    send: 'Pas envoyé. Ton message est gardé ici, réessaie.',
  },
  message: 'Message vocal',
  play: 'Écouter',
  pause: 'Pause',
  seek: 'Position',
  playFailed: 'Lecture impossible.',
  speed: 'Vitesse',
  rate: (rate) => `${String(rate).replace('.', ',')}×`,
  position: (current, total) => `${current} sur ${total}`,
}
