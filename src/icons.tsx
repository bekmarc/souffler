import type { ReactNode } from 'react'

/** Toutes les icônes d'un bouton, empilées : l'une s'efface pendant que l'autre arrive, même si on change d'avis en route. */
export function Icons({ all, show }: { all: Record<string, ReactNode>; show: string }) {
  return (
    <span data-voice-icons="">
      {Object.entries(all).map(([name, children]) => (
        <span key={name} data-on={name === show}>
          {children}
        </span>
      ))}
    </span>
  )
}

const icon = (children: ReactNode) =>
  function Icon() {
    return (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    )
  }

export const MicrophoneIcon = icon(
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
    <path d="M6 11a6 6 0 0 0 12 0M12 17v4" />
  </>,
)
export const ArrowUpIcon = icon(<path d="M12 19V5M6 11l6-6 6 6" />)
export const SpeakerIcon = icon(
  <>
    <path d="M5 10v4h3l4 4V6l-4 4Z" fill="currentColor" />
    <path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10" />
  </>,
)
export const StopIcon = icon(<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />)
export const TrashIcon = icon(<path d="M5 7h14M10 7V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v2M7 7l1 12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1l1-12" />)
export const LockIcon = icon(
  <>
    <rect x="6" y="11" width="12" height="9" rx="2" fill="currentColor" />
    <path d="M9 11V8a3 3 0 0 1 6 0v3" />
  </>,
)
export const ChevronIcon = icon(<path d="m14 7-5 5 5 5" />)
export const PlayIcon = icon(<path d="M8 6v12l10-6Z" fill="currentColor" />)
export const PauseIcon = icon(<path d="M9 7v10M15 7v10" strokeWidth="3.5" />)
export const SpinnerIcon = icon(<path d="M12 4a8 8 0 1 0 8 8" data-voice-spinner="" />)
