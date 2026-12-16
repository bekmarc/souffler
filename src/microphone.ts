import { hush, setSession } from './playback'
import { loudness } from './recorder'
import type { Microphone } from './recorder'
import { forgetMicrophone, hideSounds, playSound } from './sounds'

/* Chrome et Firefox écrivent du WebM ; Safari, du MP4. Chrome sait aussi faire du MP4,
   mais on garde WebM en premier : c'est là que son enregistreur est le plus éprouvé. */
const FORMATS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']

/** Le volume du moment, de 0 à 1. */
export function createMeter(analyser: AnalyserNode) {
  analyser.fftSize = 1024
  const samples = new Float32Array(analyser.fftSize)
  return () => {
    analyser.getFloatTimeDomainData(samples)
    let sum = 0
    for (const sample of samples) sum += sample * sample
    return loudness(Math.sqrt(sum / samples.length))
  }
}

const unsupported = () => new DOMException('Recording is not supported here', 'NotSupportedError')

type Line = { stream: MediaStream; context: AudioContext; hangUp: () => Promise<void> }

/** Le micro a déjà été accepté sur cette page : le demander n'ouvrira plus de question. */
let allowed = false
let ahead: Promise<Line> | null = null

async function openLine(): Promise<Line> {
  // `mediaDevices` n'existe pas sur une page sans HTTPS.
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices) throw unsupported()
  hush() // sinon le micro enregistrerait le message en cours de lecture

  // En mode lecture, Safari couperait le micro.
  setSession('play-and-record')
  let stream: MediaStream | undefined
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    allowed = true
    const context = new AudioContext()
    void context.resume().catch(() => {})
    const tracks = stream.getTracks()
    let closing: Promise<void> | null = null
    const hangUp = () => {
      if (closing) return closing
      for (const track of tracks) track.stop()
      setSession('auto')
      return (closing = context.close().catch(() => {}))
    }
    return { stream, context, hangUp }
  } catch (reason) {
    for (const track of stream?.getTracks() ?? []) track.stop()
    setSession('auto')
    throw reason
  }
}

/** Dès que le doigt se pose : le micro s'ouvre pendant qu'on attend de comprendre le geste. Rien n'est enregistré. */
export function warmMicrophone() {
  // La première fois, la question d'autorisation doit venir d'un vrai geste, pas d'un doigt qui passe.
  if (!allowed || ahead) return
  ahead = openLine()
  ahead.catch(() => {}) // dite au démarrage, s'il a lieu
}

/** Le geste n'a rien donné : on rend le micro. */
export function coolMicrophone() {
  ahead?.then((line) => line.hangUp(), () => {})
  ahead = null
}

/** `sounds` : dire « à toi » dès que ça enregistre. */
export async function openMicrophone(onLost: () => void, sounds: boolean): Promise<Microphone> {
  const opening = ahead ?? openLine()
  ahead = null
  const { stream, context, hangUp } = await opening

  try {
    const analyser = context.createAnalyser()
    let heard: AudioNode = context.createMediaStreamSource(stream)
    let recorded = stream
    if (sounds) {
      // Le message passe par le moteur audio, pour que nos sons en soient effacés. S'il ne démarre pas, on s'en passe.
      if (context.state !== 'running') await Promise.race([context.resume(), new Promise((resolve) => setTimeout(resolve, 250))])
      if (context.state === 'running') {
        heard = hideSounds(context, heard)
        const cleaned = context.createMediaStreamDestination()
        cleaned.channelCount = 1
        heard.connect(cleaned)
        recorded = cleaned.stream
      }
    }
    heard.connect(analyser)

    const mimeType = FORMATS.find((format) => MediaRecorder.isTypeSupported(format))
    const recorder = new MediaRecorder(recorded, { mimeType, audioBitsPerSecond: 32_000 })
    const chunks: Blob[] = []
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    })
    const stopped = new Promise<void>((resolve) => recorder.addEventListener('stop', () => resolve(), { once: true }))
    stream.getAudioTracks()[0].addEventListener('ended', onLost)

    // Un morceau par seconde : si l'onglet plante, seule la dernière seconde manque.
    recorder.start(1000)
    // Après, jamais avant : les premiers mots comptent plus que le son.
    if (recorded !== stream) void playSound('start')

    const close = () => {
      if (recorder.state !== 'inactive') recorder.stop()
      forgetMicrophone(context)
      return hangUp()
    }

    return {
      level: createMeter(analyser),
      async stop() {
        if (recorder.state !== 'inactive') recorder.stop()
        await stopped
        // Le micro est rendu avant le message : sinon Safari le lirait encore en mode micro. Sans jamais le retenir longtemps.
        await Promise.race([close(), new Promise((resolve) => setTimeout(resolve, 300))])
        // Sans les codecs : certains serveurs refusent « audio/webm;codecs=opus ».
        return new Blob(chunks, { type: recorder.mimeType.split(';')[0] })
      },
      close: () => void close(),
    }
  } catch (reason) {
    forgetMicrophone(context)
    void hangUp()
    throw reason
  }
}
