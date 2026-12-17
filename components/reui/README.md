# ReUI (vendored)

`event-calendar/` and `icon-stack.tsx` are vendored from ReUI (https://reui.io, MIT),
installed with `npx shadcn@latest add @reui/event-calendar` on 2026-10-13 (ReUI v2.8).
The calendar page uses them through `components/os/calendar/event-calendar-view.tsx`.

The calendar is built on Base UI primitives, while the app's shared `components/ui`
is Radix. So its six primitives (button, calendar, dropdown-menu, popover,
scroll-area, tooltip) are vendored separately in `ui/` from the shadcn base-vega
style, and only these files import them. Nothing in `components/ui` was changed.
Extra dependencies: `@base-ui/react`, `@date-fns/tz`.

To update: run the shadcn command in a scratch git worktree, copy
`components/reui/**` back, and point the six primitive imports at `@/components/reui/ui/*`.
