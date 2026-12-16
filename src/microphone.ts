import { hush, setSession } from './playback'
import { loudness } from './recorder'
import type { Microphone } from './recorder'
import { forgetMicrophone, hideSounds, playSound } from './sounds'

/* Chrome and Firefox write WebM, Safari writes MP4. Chrome can write MP4 too,
   but WebM stays first: that is where its recorder is the most proven. */
const FORMATS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']

/** Current volume, from 0 to 1. */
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

/** The microphone was already allowed on this page: asking for it will not open a question. */
let allowed = false
let ahead: Promise<Line> | null = null

async function openLine(): Promise<Line> {
  // `mediaDevices` does not exist on a page without HTTPS.
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices) throw unsupported()
  hush() // otherwise the microphone would record the message being played

  // In playback mode, Safari would cut the microphone.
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

/** As soon as the finger is down: the microphone opens while we work out the gesture. Nothing is recorded. */
export function warmMicrophone() {
  // The first time, the permission question must come from a real gesture, not from a passing finger.
  if (!allowed || ahead) return
  ahead = openLine()
  ahead.catch(() => {}) // reported on start, if there is one
}

/** The gesture came to nothing: give the microphone back. */
export function coolMicrophone() {
  ahead?.then((line) => line.hangUp(), () => {})
  ahead = null
}

/** `sounds`: play “your turn” as soon as it records. */
export async function openMicrophone(onLost: () => void, sounds: boolean): Promise<Microphone> {
  const opening = ahead ?? openLine()
  ahead = null
  const { stream, context, hangUp } = await opening

  try {
    const analyser = context.createAnalyser()
    let heard: AudioNode = context.createMediaStreamSource(stream)
    let recorded = stream
    if (sounds) {
      // The message goes through the audio engine, so that our sounds can be removed from it. If it does not start, do without.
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

    // One chunk per second: if the tab crashes, only the last second is missing.
    recorder.start(1000)
    // After, never before: the first words matter more than the sound.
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
        // The microphone is given back before the message: otherwise Safari would still play it in microphone mode. Never held back for long.
        await Promise.race([close(), new Promise((resolve) => setTimeout(resolve, 300))])
        // Without the codecs: some servers refuse “audio/webm;codecs=opus”.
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
