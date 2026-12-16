import { leaveTurn, takeTurn } from '../src/playback.ts'
import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import { createRecorder, formatTime, loudness, resample } from '../src/recorder.ts'
import type { Microphone, Recording, RecorderOptions } from '../src/recorder.ts'

const flush = () => new Promise<void>((resolve) => setImmediate(resolve))
let clock = 0

/** Avance l'horloge et les minuteurs ensemble, puis laisse finir les promesses. */
const wait = async (ms: number) => {
  for (let left = ms; left > 0; left -= 20) {
    clock += Math.min(20, left)
    mock.timers.tick(Math.min(20, left))
  }
  await flush()
}

beforeEach(() => {
  clock = 0
  mock.timers.reset()
  mock.timers.enable({ apis: ['setInterval'] })
})

function setup(options: Partial<RecorderOptions> & { level?: number; review?: boolean; max?: number; size?: number } = {}) {
  const sent: Recording[] = []
  let closed = 0
  let lose = () => {}
  const microphone: Microphone = {
    level: () => options.level ?? 0.5,
    stop: async () => new Blob(['x'.repeat(options.size ?? 4)]),
    close: () => void closed++,
  }
  const recorder = createRecorder({
    openMicrophone: async (onLost) => {
      lose = onLost
      return microphone
    },
    onSend: (recording) => void sent.push(recording),
    maxDuration: () => options.max ?? 60_000,
    reviewFirst: () => options.review ?? false,
    now: () => clock,
    ...options,
  })
  return { recorder, sent, microphone, closed: () => closed, lose: () => lose(), status: () => recorder.getState().status }
}

test('maintenir puis relâcher envoie le message et éteint le micro', async () => {
  const { recorder, sent, closed, status } = setup()
  await recorder.start(true)
  assert.equal(status(), 'recording')
  await wait(1200)
  recorder.letGo()
  await flush()
  assert.equal(sent.length, 1)
  assert.equal(sent[0].duration, 1200)
  assert.equal(sent[0].peaks.length, 20)
  assert.equal(closed(), 1)
  assert.equal(status(), 'idle')
})

test('un appui bref passe en mains libres au lieu d’envoyer un message vide', async () => {
  const { recorder, sent, status } = setup()
  await recorder.start(true)
  await wait(100)
  recorder.letGo()
  await flush()
  assert.equal(status(), 'recording')
  assert.equal(recorder.getState().locked, true)
  assert.equal(sent.length, 0)
})

test('lâcher pendant la demande d’autorisation continue en mains libres', async () => {
  let allow: (microphone: Microphone) => void = () => {}
  const { recorder, microphone, status } = setup({ openMicrophone: () => new Promise((resolve) => (allow = resolve)) })
  const started = recorder.start(true)
  assert.equal(status(), 'requesting')
  recorder.letGo()
  allow(microphone)
  await started
  assert.equal(status(), 'recording')
  assert.equal(recorder.getState().locked, true)
})

test('annuler pendant la demande éteint le micro dès qu’il s’ouvre', async () => {
  let allow: (microphone: Microphone) => void = () => {}
  const { recorder, microphone, closed, status } = setup({ openMicrophone: () => new Promise((resolve) => (allow = resolve)) })
  const started = recorder.start(true)
  recorder.cancel()
  allow(microphone)
  await started
  assert.equal(status(), 'idle')
  assert.equal(closed(), 1)
})

test('annuler jette tout, sans rien envoyer', async () => {
  const { recorder, sent, closed, status } = setup()
  await recorder.start(true)
  await wait(900)
  recorder.cancel()
  recorder.letGo()
  await flush()
  assert.equal(status(), 'idle')
  assert.equal(sent.length, 0)
  assert.equal(closed(), 1)
})

test('arrêter fait réécouter, puis envoyer', async () => {
  const { recorder, sent, status } = setup()
  await recorder.start(false)
  await wait(900)
  await recorder.stop()
  assert.equal(status(), 'review')
  assert.equal(sent.length, 0)
  await recorder.send()
  assert.equal(sent.length, 1)
  assert.equal(status(), 'idle')
})

test('reviewFirst : relâcher fait réécouter', async () => {
  const { recorder, sent, status } = setup({ review: true })
  await recorder.start(true)
  await wait(900)
  recorder.letGo()
  await flush()
  assert.equal(status(), 'review')
  assert.equal(sent.length, 0)
})

test('un envoi raté garde le message, et on peut réessayer', async () => {
  let online = false
  let received: Recording | undefined
  const { recorder, status } = setup({
    onSend: async (recording) => {
      if (!online) throw new Error('offline')
      received = recording
    },
  })
  await recorder.start(true)
  await wait(900)
  recorder.letGo()
  await flush()
  assert.equal(status(), 'review')
  assert.equal(recorder.getState().error, 'send')
  const kept = recorder.getState().recording
  online = true
  await recorder.send()
  assert.equal(received, kept)
  assert.equal(status(), 'idle')
})

test('deux appuis sur Envoyer n’envoient qu’une fois', async () => {
  let calls = 0
  const { recorder } = setup({ onSend: async () => void calls++ })
  await recorder.start(false)
  await wait(900)
  await Promise.all([recorder.send(), recorder.send()])
  assert.equal(calls, 1)
})

test('la durée maximale arrête sans envoyer', async () => {
  const { recorder, sent, status } = setup({ max: 1000 })
  await recorder.start(true)
  await wait(1500)
  assert.equal(status(), 'review')
  assert.equal(recorder.getState().recording?.duration, 1000)
  recorder.letGo()
  await flush()
  assert.equal(sent.length, 0)
})

test('un micro débranché garde ce qui a été dit', async () => {
  const { recorder, lose, status } = setup()
  await recorder.start(false)
  await wait(900)
  lose()
  await flush()
  assert.equal(status(), 'review')
  assert.equal(recorder.getState().recording?.duration, 900)
})

test('un micro muet est signalé', async () => {
  const { recorder } = setup({ level: 0 })
  await recorder.start(false)
  await wait(2000)
  assert.equal(recorder.getState().silent, false)
  await wait(1000)
  assert.equal(recorder.getState().silent, true)
})

test('chaque panne du micro a son erreur', async () => {
  for (const [name, error] of [
    ['NotAllowedError', 'denied'],
    ['NotFoundError', 'no-microphone'],
    ['NotSupportedError', 'unsupported'],
    ['NotReadableError', 'failed'],
  ]) {
    const { recorder, status } = setup({ openMicrophone: async () => Promise.reject(new DOMException('', name)) })
    await recorder.start(true)
    assert.equal(status(), 'idle')
    assert.equal(recorder.getState().error, error)
  }
})

test('un fichier vide est une erreur, pas un message', async () => {
  const { recorder, sent, status } = setup({ size: 0 })
  await recorder.start(true)
  await wait(900)
  recorder.letGo()
  await flush()
  assert.equal(status(), 'idle')
  assert.equal(recorder.getState().error, 'failed')
  assert.equal(sent.length, 0)
})

test('resample garde les sommets, et allonge les messages courts', () => {
  assert.deepEqual(resample([0.1, 0.9, 0.2, 0.3], 2), [0.9, 0.3])
  assert.deepEqual(resample([0.4, 0.8], 4), [0.4, 0.4, 0.8, 0.8])
  assert.deepEqual(resample([], 2), [0, 0])
})

test('une voix normale remplit l’onde, une pièce calme la laisse plate', () => {
  assert.equal(loudness(0), 0)
  assert.equal(loudness(0.001), 0)
  assert.ok(loudness(0.03) > 0.6)
  assert.equal(loudness(0.5), 1)
})

test('formatTime', () => {
  assert.equal(formatTime(0), '0:00')
  assert.equal(formatTime(65_900), '1:05')
})

test('la fin de chaque message est connue, pour être annoncée', async () => {
  const { recorder } = setup()
  await recorder.start(false)
  await wait(900)
  await recorder.send()
  assert.equal(recorder.getState().outcome, 'sent')
  await recorder.start(false)
  assert.equal(recorder.getState().outcome, null)
  recorder.cancel()
  assert.equal(recorder.getState().outcome, 'discarded')
})

test('les dix dernières secondes sont signalées', async () => {
  const { recorder } = setup({ max: 12_000 })
  await recorder.start(false)
  await wait(1500)
  assert.equal(recorder.getState().ending, false)
  await wait(700)
  assert.equal(recorder.getState().ending, true)
  await recorder.stop()
  assert.equal(recorder.getState().ending, false)
})

test('la lecture sort du mode micro, sans toucher au son qui a pris la place', () => {
  const session = { type: 'auto' }
  Object.defineProperty(navigator, 'audioSession', { value: session, configurable: true })
  const first = () => {}
  const second = () => {}
  session.type = 'play-and-record'
  takeTurn(first)
  assert.equal(session.type, 'playback')
  takeTurn(second)
  // L'événement « pause » du premier arrive après le départ du second.
  leaveTurn(first)
  assert.equal(session.type, 'playback')
  leaveTurn(second)
  assert.equal(session.type, 'auto')
})
