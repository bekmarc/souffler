import { useEffect, useState } from 'react'

/**
 * Keeps the old value while it folds away, then shows the new one.
 * `kind` says when to animate: a function written in the JSX changes on every render without being another animation.
 */
export function useSwap<T>(value: T, kind: string) {
  const [shown, setShown] = useState({ value, kind })
  const swapping = shown.kind !== kind
  useEffect(() => {
    if (!swapping) return
    const timer = setTimeout(() => setShown({ value, kind }), 120)
    return () => clearTimeout(timer)
    // `value` is read when `kind` changes: following it would restart the wait endlessly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swapping, kind])
  return [swapping ? shown.value : value, swapping] as const
}
