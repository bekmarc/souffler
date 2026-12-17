# Souffler

[Français](README.fr.md)

Voice messages for React: hold to talk, slide to cancel, listen, send.

A recorder bar for chats, an orb for assistants, and a message player. No
dependencies besides React.

<a href="https://souffler.bekmarc.com/#/en">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="https://souffler.bekmarc.com/demo-still.webp">
    <img src="https://souffler.bekmarc.com/demo.webp" width="420" alt="A voice message is recorded and sent, another one is cancelled, and a third one is listened to before sending.">
  </picture>
</a>

```sh
npm install souffler
```

[Documentation and live examples](https://souffler.bekmarc.com/#/en)

## Usage

```tsx
import { VoicePlayer, VoiceRecorder } from 'souffler'
import type { Recording } from 'souffler'
import { useState } from 'react'

function Chat() {
  const [messages, setMessages] = useState<Recording[]>([])
  return (
    <>
      {messages.map((message, i) => (
        <VoicePlayer key={i} src={message.blob} duration={message.duration} peaks={message.peaks} />
      ))}
      <VoiceRecorder onSend={(message) => setMessages([...messages, message])} />
    </>
  )
}
```

In a real app, upload the file in `onSend` and return the promise: if it fails,
the message is kept and the person can try again. Save `duration` and `peaks`
with the file, the player needs them.

## Components

| | |
| --- | --- |
| `<VoiceRecorder>` | The bar. Hold to talk, or tap to talk hands-free. Give it your text field as a child. |
| `<VoiceOrb>` | The orb. Tap to talk, tap to send. Plays the `reply`, and a tap interrupts it. |
| `<VoicePlayer>` | Plays a message: speed, drag on the wave, five animations or your own. |
| `useVoiceRecorder` | Everything the bar does, without its look: bring your own buttons. |

Every prop is described in the [documentation](https://souffler.bekmarc.com/#/en/api).

## UI libraries

With shadcn/ui, colours, corners and icons come from your theme:

```sh
npx shadcn@latest add https://souffler.bekmarc.com/r/voice.json
```

With any other library, `useVoiceRecorder` works with your own buttons. Every part also takes a
class (`classNames`), every icon can be replaced (`icons`), and `unstyled` removes
our look altogether.

Tried with Vite, Next.js, Tailwind 4, Material UI, React 18 and React 19.

## Good to know

- The microphone needs HTTPS, except on `localhost`.
- The format depends on the browser (WebM, MP4 or Ogg). Read it in `blob.type`.
- Text is in English by default. `frenchLabels` is included, or give your own.
- Colours are CSS variables: `--voice-accent`, `--voice-on-accent`,
  `--voice-surface`, `--voice-text`, `--voice-muted`, `--voice-danger`, `--voice-radius`.
- Tried by hand on an iPad and an Android phone. Not tried yet on an iPhone.

## Development

```sh
npm install
npm run dev      # builds again at each change
npm test
npm run build
```

## Thanks

To [Sonner](https://github.com/emilkowalski/sonner) and
[Vaul](https://github.com/emilkowalski/vaul), by Emil Kowalski, whose components
and documentation inspired this one.

MIT
