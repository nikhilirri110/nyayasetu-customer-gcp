"use client"

import * as React from "react"

/** The exact shape callers pass to `useDocumentViewer().open()`. */
export type ViewerDoc = {
  id?: string
  name: string
  url: string
  fileType?: string
}

type ViewerState = {
  tabs: ViewerDoc[]
  activeIndex: number
  isOpen: boolean
}

type ViewerAction =
  | { type: "open"; doc: ViewerDoc }
  | { type: "closeAll" }
  | { type: "closeTab"; index: number }
  | { type: "setActiveIndex"; index: number }

const initialState: ViewerState = { tabs: [], activeIndex: 0, isOpen: false }

function keyOf(doc: ViewerDoc): string {
  return doc.id ?? doc.url
}

function reducer(state: ViewerState, action: ViewerAction): ViewerState {
  switch (action.type) {
    case "open": {
      const existing = state.tabs.findIndex((t) => keyOf(t) === keyOf(action.doc))
      if (existing !== -1) {
        return {
          ...state,
          tabs: state.tabs.map((t, i) => (i === existing ? action.doc : t)),
          activeIndex: existing,
          isOpen: true,
        }
      }
      return {
        ...state,
        tabs: [...state.tabs, action.doc],
        activeIndex: state.tabs.length,
        isOpen: true,
      }
    }
    case "closeAll":
      return { tabs: [], activeIndex: 0, isOpen: false }
    case "closeTab": {
      const next = state.tabs.filter((_, i) => i !== action.index)
      if (next.length === 0) {
        return { tabs: [], activeIndex: 0, isOpen: false }
      }
      let activeIndex = state.activeIndex
      if (action.index < activeIndex) activeIndex -= 1
      else if (action.index === activeIndex) activeIndex = Math.min(activeIndex, next.length - 1)
      return { ...state, tabs: next, activeIndex }
    }
    case "setActiveIndex":
      return { ...state, activeIndex: action.index }
    default:
      return state
  }
}

type ViewerActions = {
  open: (doc: ViewerDoc) => void
  close: () => void
  closeAll: () => void
  closeTab: (index: number) => void
  setActiveIndex: (index: number) => void
}

const ValuesCtx = React.createContext<ViewerState | null>(null)
// Actions are built once from `dispatch` (React guarantees a stable identity
// for it), so this context NEVER changes after mount — that's what gives
// `open`/`close` a stable identity for consumers that depend on them
// (mirrors the split-context pattern in components/header-actions.tsx).
const ActionsCtx = React.createContext<ViewerActions | null>(null)

export function DocumentViewerProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(reducer, initialState)

  const actions = React.useMemo<ViewerActions>(
    () => ({
      open: (doc: ViewerDoc) => dispatch({ type: "open", doc }),
      close: () => dispatch({ type: "closeAll" }),
      closeAll: () => dispatch({ type: "closeAll" }),
      closeTab: (index: number) => dispatch({ type: "closeTab", index }),
      setActiveIndex: (index: number) => dispatch({ type: "setActiveIndex", index }),
    }),
    []
  )

  return (
    <ActionsCtx.Provider value={actions}>
      <ValuesCtx.Provider value={state}>{children}</ValuesCtx.Provider>
    </ActionsCtx.Provider>
  )
}

/** Public API: open or close the viewer overlay. Stable identity — safe to
 * pass into effect dependency arrays or memoized callbacks. */
export function useDocumentViewer(): { open: (doc: ViewerDoc) => void; close: () => void } {
  const actions = React.useContext(ActionsCtx)
  if (!actions) {
    throw new Error("useDocumentViewer must be used within a DocumentViewerProvider")
  }
  // `actions` itself is already stable (see ActionsCtx comment above), but we
  // still allocate a fresh `{ open, close }` object literal on every call —
  // memoize it so consumers that depend on the return value (effect deps,
  // memoized callbacks) actually get the stable identity this hook promises.
  return React.useMemo(() => ({ open: actions.open, close: actions.close }), [actions])
}

/** Internal hook for the overlay component (tabs, active tab, close-all/close-tab). */
export function useViewerState() {
  const values = React.useContext(ValuesCtx)
  const actions = React.useContext(ActionsCtx)
  if (!values || !actions) {
    throw new Error("useViewerState must be used within a DocumentViewerProvider")
  }
  return { ...values, ...actions }
}
