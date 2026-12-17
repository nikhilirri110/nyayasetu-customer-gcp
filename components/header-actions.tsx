"use client"

import * as React from "react"

type HeaderValues = { actions: React.ReactNode; itemTitle: string | null }
type HeaderSetters = {
  setActions: React.Dispatch<React.SetStateAction<React.ReactNode>>
  setItemTitle: React.Dispatch<React.SetStateAction<string | null>>
}

const ValuesCtx = React.createContext<HeaderValues | null>(null)
// Setter identities are stable (React guarantees), so this context NEVER
// changes after mount — hook callers subscribing here can't be re-rendered
// by header updates, which is what makes passing inline JSX safe (no loop).
const SettersCtx = React.createContext<HeaderSetters | null>(null)

export function HeaderActionsProvider({ children }: { children: React.ReactNode }) {
  const [actions, setActions] = React.useState<React.ReactNode>(null)
  const [itemTitle, setItemTitle] = React.useState<string | null>(null)
  const setters = React.useMemo(() => ({ setActions, setItemTitle }), [])
  const values = React.useMemo(() => ({ actions, itemTitle }), [actions, itemTitle])
  return (
    <SettersCtx.Provider value={setters}>
      <ValuesCtx.Provider value={values}>{children}</ValuesCtx.Provider>
    </SettersCtx.Provider>
  )
}

/** Detail pages inject header-right content; cleared automatically on unmount.
 * Inline JSX is safe: this hook only subscribes to the (never-changing) setter
 * context, so header updates can't re-render the caller into a loop. */
export function useHeaderActions(node: React.ReactNode) {
  const setters = React.useContext(SettersCtx)
  const setActions = setters?.setActions
  React.useEffect(() => {
    if (!setActions) return
    setActions(node)
    return () => setActions(null)
  }, [setActions, node])
}

/** Detail pages push their item title into the breadcrumb. */
export function useHeaderTitle(title?: string) {
  const setters = React.useContext(SettersCtx)
  const setItemTitle = setters?.setItemTitle
  React.useEffect(() => {
    if (!setItemTitle) return
    setItemTitle(title ?? null)
    return () => setItemTitle(null)
  }, [setItemTitle, title])
}

export function useHeaderState() {
  const values = React.useContext(ValuesCtx)
  return { actions: values?.actions ?? null, itemTitle: values?.itemTitle ?? null }
}
