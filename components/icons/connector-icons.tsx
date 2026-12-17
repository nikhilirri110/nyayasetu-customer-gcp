// Brand marks for connector rows (lucide ships no brand icons). Multi-color
// per each brand's guidelines so the settings list reads like the real apps.

export function GmailIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#4285f4" d="M45,16.2l-5,2.75l-5,4.75L35,40h7c1.657,0,3-1.343,3-3V16.2z" />
      <path fill="#34a853" d="M3,16.2l3.614,1.71L13,23.7V40H6c-1.657,0-3-1.343-3-3V16.2z" />
      <path fill="#fbbc04" d="M35,11.2V23.7l-11,8.25l-11-8.25V11.2l11,8.25L35,11.2z" />
      <path fill="#ea4335" d="M3,16.2v-3.7c0-3.71,4.24-5.825,7.2-3.6L13,11.2v12.5L3,16.2z" />
      <path fill="#c5221f" d="M45,16.2v-3.7c0-3.71-4.24-5.825-7.2-3.6L35,11.2v12.5L45,16.2z" />
    </svg>
  )
}

export function GoogleCalendarIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="3" y="4.5" width="18" height="16" rx="2" fill="#fff" stroke="#dadce0" />
      <rect x="3" y="4.5" width="18" height="4" rx="2" fill="#1a73e8" />
      <rect x="3" y="6.5" width="18" height="2" fill="#1a73e8" />
      <rect x="6.5" y="2.5" width="1.6" height="4" rx="0.8" fill="#1a73e8" />
      <rect x="15.9" y="2.5" width="1.6" height="4" rx="0.8" fill="#1a73e8" />
      <text x="12" y="17.5" textAnchor="middle" fontSize="9" fontWeight="600" fill="#1a73e8" fontFamily="system-ui, sans-serif">31</text>
    </svg>
  )
}

export function GoogleDriveIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="2" y="2" width="20" height="20" rx="3" fill="#fff" stroke="#dadce0" />
      <path fill="#00ac47" d="M9.9 6 5 14.5h4.9L14.8 6z" />
      <path fill="#ffba00" d="M9.9 6h4.9l4.9 8.5h-4.9z" />
      <path fill="#2684fc" d="M6 15.5h12l-2 3.5H8z" />
    </svg>
  )
}

export function GoogleSheetsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="4" y="2.5" width="16" height="19" rx="1.5" fill="#fff" stroke="#dadce0" />
      <rect x="6.5" y="6" width="11" height="12" fill="#0f9d58" />
      <g fill="#fff">
        <rect x="6.5" y="6" width="11" height="2.4" />
        <rect x="6.5" y="9.4" width="11" height="1" />
        <rect x="6.5" y="12.2" width="11" height="1" />
        <rect x="6.5" y="15" width="11" height="1" />
        <rect x="10.8" y="6" width="1" height="12" />
        <rect x="14" y="6" width="1" height="12" />
      </g>
    </svg>
  )
}

export function GoogleMeetIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="2" y="4" width="14" height="16" rx="2" fill="#fff" stroke="#dadce0" />
      <rect x="4.5" y="9" width="9" height="6" rx="1" fill="#188038" />
      <path d="M16.5 10.5 21 8v8l-4.5-2.5z" fill="#188038" />
    </svg>
  )
}

// Microsoft 365 app tiles are a solid brand-color rounded square with a white
// glyph — matching that convention rather than attempting the full official
// logo keeps these simple and reliably legible at small sizes.
export function OutlookMailIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="22" height="22" rx="4" fill="#0078D4" />
      <rect x="5" y="7" width="14" height="10" rx="1.2" fill="#fff" />
      <path d="M5.6 7.6 12 12.5l6.4-4.9" stroke="#0078D4" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function OutlookCalendarIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="22" height="22" rx="4" fill="#0078D4" />
      <rect x="5" y="6" width="14" height="12" rx="1.2" fill="#fff" />
      <rect x="5" y="6" width="14" height="3.2" fill="#0078D4" />
      <rect x="7.5" y="4.5" width="1.4" height="3" rx="0.7" fill="#fff" />
      <rect x="15.1" y="4.5" width="1.4" height="3" rx="0.7" fill="#fff" />
      <rect x="7.2" y="11" width="3" height="2.4" fill="#0078D4" />
      <rect x="10.9" y="11" width="3" height="2.4" fill="#83C7FF" />
      <rect x="14.6" y="11" width="3" height="2.4" fill="#83C7FF" />
      <rect x="7.2" y="14" width="3" height="2.4" fill="#83C7FF" />
      <rect x="10.9" y="14" width="3" height="2.4" fill="#83C7FF" />
    </svg>
  )
}

export function OneDriveIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="22" height="22" rx="4" fill="#fff" stroke="#d0d7de" />
      <path d="M9.6 9.2a4.8 4.8 0 0 1 8.2 2.4 3.7 3.7 0 0 1-.5 7.4H7.2a4.2 4.2 0 0 1 .2-8.4 4.9 4.9 0 0 1 2.2-1.4Z" fill="#0078D4" />
      <path d="M7.5 10.6a5.1 5.1 0 0 1 8.9-1.7 4.9 4.9 0 0 1 1.4 2.7 3.8 3.8 0 0 0-3.1 1.6H7.2a4.2 4.2 0 0 0-3.6 2 4.3 4.3 0 0 1 3.9-4.6Z" fill="#28A8EA" />
    </svg>
  )
}

export function TeamsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="7" y="5" width="15" height="14" rx="3" fill="#6264A7" />
      <rect x="2" y="7" width="12" height="10" rx="2" fill="#464EB8" />
      <circle cx="16.8" cy="8" r="2" fill="#7B83EB" />
      <circle cx="19.4" cy="11.2" r="1.7" fill="#7B83EB" />
      <path d="M7 10h5v1.8h-1.6V15H8.7v-3.2H7z" fill="#fff" />
    </svg>
  )
}

export function DocuSignIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="2" y="2" width="20" height="20" rx="4" fill="#005CB9" />
      <rect x="5" y="6" width="14" height="12" rx="1.5" fill="#fff" />
      <path d="M7 9h6v1.5H7z" fill="#005CB9" />
      <path d="M7 12h8v1.2H7z" fill="#ccddeb" />
      <path d="M12.5 15.5c-1 0-1.5-0.8-1.5-1.5 0-0.6 0.3-1 1-1 0.8 0 1.5 0.5 1.5 1s-0.5 1-1.2 1.4l1.2 0.3c-0.2 0.5-0.6 0.4-1 0.3L12.5 15.5z" fill="#FFC72C" />
    </svg>
  )
}
