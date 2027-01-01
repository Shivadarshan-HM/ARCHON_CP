import { memo } from 'react'
import { ShieldCheck } from 'lucide-react'

export function Wordmark() {
  return (
    <>
      <svg width="24" height="18" viewBox="0 0 23 17" fill="currentColor" aria-hidden="true">
            <path d="M8.15 .9H4.55L.5 9.3h3.6ZM17 0h-3.6L6.15 16.4h3.6ZM22.9 0h-3.6L15 7.6h3.6ZM22.6 6.9H19l-4.95 9.5h3.6Z" />
          </svg>
      ARCHON
    </>
  )
}

export const InputHeader = memo(function InputHeader() {
  return (
      <header className="input-header">
        <a href="landing.html" aria-label="ARCHON home">
          <img src="/archon.svg" alt="" /> ARCHON
        </a>
        <span className="scan-brand">Repository analyzer</span>
        <span>
          <ShieldCheck size={17} aria-hidden="true" /> Runs in your browser
        </span>
      </header>
  )
})
 
export function ArchitectureMark() {
  return (
    <svg className="architecture-mark" viewBox="0 0 340 168" fill="none" aria-hidden="true">
      <defs>
        <pattern id="draft-grid" width="44" height="22" patternUnits="userSpaceOnUse">
          <path d="M0 11 22 0 44 11 22 22Z" stroke="#76adff" strokeOpacity=".2" strokeWidth=".7" />
        </pattern>
        <linearGradient id="slab" x2="1" y2="1">
          <stop stopColor="#619bff" stopOpacity=".54"/>
          <stop offset="1" stopColor="#184589" stopOpacity=".28"/>
        </linearGradient>
      </defs>
      <path fill="url(#draft-grid)" d="M0 0H340V168H0Z" />
      <g stroke="#81b6ff" strokeLinejoin="round">
        {[108, 84, 60].map((y, i) => (
          <g key={y} transform={'translate(176 '+y+')'} opacity={.48+i*.26}>
            <path d="M-70 0 0 -35 70 0V7L0 42 -70 7Z" fill="#102a53"/>
            <path d="M-70 0 0 -35 70 0 0 35Z" fill="url(#slab)" />
            <path d="M0 35V42" />
          </g>
        ))}
        <path d="M106 60V108M246 60V108M176 95V143" strokeDasharray="2 4"/>
        <path d="M106 84 67 65 36 81M246 84 287 64 316 78M206 128 244 147 277 131" />
        {[ [67,65],[287,64],[244,147],[176,60] ].map(([cx,cy]) =>
          <circle key={cx} cx={cx} cy={cy} r="3" fill="white" />
        )}
      </g>
    </svg>
  )
}
