import * as React from "react"

/**
 * Tracks whether a CSS media query currently matches. Complements
 * `useIsMobile` (hooks/use-mobile.ts) for viewport decisions that don't fit
 * its fixed mobile/desktop split — e.g. the assistant artifact panel, which
 * needs the `lg` breakpoint specifically (below it, docs fall back to the
 * full-screen overlay instead of the side-by-side panel).
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = React.useState<boolean>(() => {
    if (typeof window === "undefined") return false
    return window.matchMedia(query).matches
  })

  React.useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setMatches(mql.matches)
    onChange()
    mql.addEventListener("change", onChange)
    return () => mql.removeEventListener("change", onChange)
  }, [query])

  return matches
}
