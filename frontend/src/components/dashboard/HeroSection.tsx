const HERO_PARTICLE_POINTS = [
  { x: 96, y: 92, r: 1.3, o: 0.25 },
  { x: 122, y: 84, r: 1.4, o: 0.32 },
  { x: 148, y: 76, r: 1.5, o: 0.38 },
  { x: 174, y: 70, r: 1.5, o: 0.45 },
  { x: 202, y: 66, r: 1.6, o: 0.5 },
  { x: 228, y: 62, r: 1.7, o: 0.58 },
  { x: 254, y: 55, r: 1.8, o: 0.68 },
  { x: 280, y: 46, r: 1.9, o: 0.76 },
  { x: 306, y: 36, r: 2.0, o: 0.85 },
  { x: 332, y: 28, r: 1.9, o: 0.78 },
  { x: 358, y: 24, r: 1.7, o: 0.62 },
  { x: 386, y: 27, r: 1.5, o: 0.45 },
  { x: 162, y: 94, r: 1.2, o: 0.28 },
  { x: 190, y: 88, r: 1.3, o: 0.34 },
  { x: 218, y: 82, r: 1.5, o: 0.44 },
  { x: 246, y: 74, r: 1.6, o: 0.52 },
  { x: 274, y: 64, r: 1.7, o: 0.62 },
  { x: 302, y: 52, r: 1.8, o: 0.72 },
  { x: 330, y: 44, r: 1.7, o: 0.64 },
  { x: 358, y: 40, r: 1.5, o: 0.5 },
  { x: 386, y: 44, r: 1.3, o: 0.36 },
  { x: 238, y: 95, r: 1.2, o: 0.32 },
  { x: 266, y: 86, r: 1.4, o: 0.42 },
  { x: 294, y: 75, r: 1.6, o: 0.52 },
  { x: 322, y: 64, r: 1.5, o: 0.48 },
  { x: 350, y: 58, r: 1.4, o: 0.4 },
  { x: 378, y: 62, r: 1.2, o: 0.3 },
]

interface HeroSectionProps {
  workspaceName?: string | null
}

export function HeroSection({ workspaceName }: HeroSectionProps) {
  return (
    <section className="dash-hero" aria-labelledby="dash-hero-heading">
      <div className="dash-hero-copy">
        <span className="dash-eyebrow">
          {workspaceName ? workspaceName.toUpperCase() : 'PERSONAL WORKSPACE'}
        </span>
        <h1 id="dash-hero-heading" className="dash-hero-title">
          Welcome to ARCHON
        </h1>
        <p className="dash-hero-subtitle">
          Turn any codebase into clear architecture, documentation, and actionable insights.
        </p>
      </div>

      <div className="dash-hero-visual" aria-hidden="true">
        <svg className="dash-hero-svg" viewBox="0 0 420 116" fill="none">
          <defs>
            <linearGradient id="heroWaveStroke" x1="40" y1="100" x2="410" y2="20" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#7FAD36" stopOpacity="0" />
              <stop offset="45%" stopColor="#B8F34A" stopOpacity="0.55" />
              <stop offset="80%" stopColor="#7FAD36" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#7FAD36" stopOpacity="0" />
            </linearGradient>
            <radialGradient id="heroWaveGlow" cx="74%" cy="42%" r="48%">
              <stop offset="0%" stopColor="#B8F34A" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#070D0B" stopOpacity="0" />
            </radialGradient>
          </defs>

          <rect x="0" y="0" width="420" height="116" fill="url(#heroWaveGlow)" />

          <path
            d="M24 102 C 110 92, 168 62, 238 56 C 296 50, 326 20, 408 26"
            stroke="url(#heroWaveStroke)"
            strokeWidth="1.25"
          />
          <path
            d="M48 108 C 128 96, 184 72, 248 68 C 304 64, 336 34, 412 40"
            stroke="url(#heroWaveStroke)"
            strokeWidth="1"
            strokeOpacity="0.8"
          />
          <path
            d="M84 112 C 156 100, 204 82, 262 80 C 314 78, 348 50, 414 56"
            stroke="url(#heroWaveStroke)"
            strokeWidth="0.9"
            strokeOpacity="0.55"
          />

          {HERO_PARTICLE_POINTS.map((point, index) => (
            <circle
              key={index}
              cx={point.x}
              cy={point.y}
              r={point.r}
              fill={index % 3 === 0 ? '#B8F34A' : '#7FAD36'}
              fillOpacity={point.o}
            />
          ))}
        </svg>
      </div>
    </section>
  )
}
