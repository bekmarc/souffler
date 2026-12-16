import { useEffect, useState } from 'react'

/**
 * Garde l'ancienne valeur le temps qu'elle se replie, puis montre la nouvelle.
 * `kind` dit quand animer : une fonction écrite dans le JSX change à chaque rendu sans être une autre animation.
 */
export function useSwap<T>(value: T, kind: string) {
  const [shown, setShown] = useState({ value, kind })
  const swapping = shown.kind !== kind
  useEffect(() => {
    if (!swapping) return
    const timer = setTimeout(() => setShown({ value, kind }), 120)
    return () => clearTimeout(timer)
    // `value` est lue quand `kind` change : la suivre relancerait l'attente sans fin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swapping, kind])
  return [swapping ? shown.value : value, swapping] as const
}
