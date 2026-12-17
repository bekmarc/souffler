# Souffler

[English](README.md)

Messages vocaux pour React : maintenir pour parler, glisser pour annuler,
réécouter, envoyer.

Une barre d’enregistrement pour les messageries, un rond pour les assistants, et
un lecteur de messages. Aucune dépendance à part React.

<a href="https://souffler.bekmarc.com/#/fr">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="https://souffler.bekmarc.com/demo-still.webp">
    <img src="https://souffler.bekmarc.com/demo.webp" width="420" alt="Un message vocal est enregistré et envoyé, un autre est annulé, un troisième est réécouté avant l’envoi.">
  </picture>
</a>

```sh
npm install souffler
```

[Documentation et exemples vivants](https://souffler.bekmarc.com/#/fr)

## Utilisation

```tsx
import { VoicePlayer, VoiceRecorder, frenchLabels } from 'souffler'
import type { Recording } from 'souffler'
import { useState } from 'react'

function Chat() {
  const [messages, setMessages] = useState<Recording[]>([])
  return (
    <>
      {messages.map((message, i) => (
        <VoicePlayer key={i} labels={frenchLabels} src={message.blob} duration={message.duration} peaks={message.peaks} />
      ))}
      <VoiceRecorder labels={frenchLabels} onSend={(message) => setMessages([...messages, message])} />
    </>
  )
}
```

Dans une vraie application, envoie le fichier dans `onSend` et rends la
promesse : si elle échoue, le message est gardé et la personne peut réessayer.
Garde `duration` et `peaks` avec le fichier, le lecteur en a besoin.

## Composants

| | |
| --- | --- |
| `<VoiceRecorder>` | La barre. Maintenir pour parler, ou toucher pour parler en mains libres. Place ton champ de texte à l’intérieur. |
| `<VoiceOrb>` | Le rond. Toucher pour parler, toucher pour envoyer. Il joue la réponse (`reply`), et un toucher l’interrompt. |
| `<VoicePlayer>` | Lit un message : vitesse, glissement sur l’onde, cinq animations ou la tienne. |
| `useVoiceRecorder` | Tout ce que fait la barre, sans son apparence : apporte tes boutons. |

Chaque prop est décrite dans la [documentation](https://souffler.bekmarc.com/#/fr/api).

## Bibliothèques d’interface

Avec shadcn/ui, les couleurs, les arrondis et les icônes viennent de ton thème :

```sh
npx shadcn@latest add https://souffler.bekmarc.com/r/voice.json
```

Avec une autre bibliothèque, `useVoiceRecorder` marche avec tes propres boutons.
Chaque partie prend aussi une classe (`classNames`), et chaque icône se remplace
(`icons`), et `unstyled` retire tout notre habillage.

Essayé avec Vite, Next.js, Tailwind 4, Material UI, React 18 et React 19.

## Bon à savoir

- Le micro exige HTTPS, sauf sur `localhost`.
- Le format dépend du navigateur (WebM, MP4 ou Ogg). Lis-le dans `blob.type`.
- Les textes sont en anglais par défaut. `frenchLabels` est fourni, ou donne les tiens.
- Les couleurs sont des variables CSS : `--voice-accent`, `--voice-on-accent`,
  `--voice-surface`, `--voice-text`, `--voice-muted`, `--voice-danger`, `--voice-radius`.
- Essayé à la main sur un iPad et un téléphone Android. Pas encore sur un iPhone.

## Développement

```sh
npm install
npm run dev      # reconstruit à chaque changement
npm test
npm run build
```

## Merci

À [Sonner](https://github.com/emilkowalski/sonner) et
[Vaul](https://github.com/emilkowalski/vaul), d’Emil Kowalski, dont les
composants et la documentation ont inspiré ceux-ci.

MIT
