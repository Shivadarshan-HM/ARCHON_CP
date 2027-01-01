import { useEffect, useRef } from 'react'
import { ArrowLeft, Boxes, CodeXml, Folder, GitBranch, ShieldCheck } from 'lucide-react'

const circuits = [
  { path: 'M-5 46H41Q53 46 53 58V162Q53 174 65 174H183Q195 174 195 186V302Q195 314 183 314H142Q130 314 130 326V365M119 174V86',
    dots: [[37,46],[130,354]], nodes: [[119,86,GitBranch],[195,241,CodeXml]] },
  { path: 'M255 54H206Q194 54 194 66V92Q194 104 182 104H116V169Q116 181 104 181H67Q55 181 55 193V295Q55 307 67 307H135',
    dots: [[210,54],[135,307]], nodes: [[116,104,Folder],[55,249,Boxes]] },
] as const

export function InputScene() {
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    const hero = nav.current!.parentElement!
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const nodes = Array.from(hero.querySelectorAll<SVGGElement>('.repo-node'))
    let frame = 0
    function reset() {
      cancelAnimationFrame(frame)
      for (const node of nodes) node.style.removeProperty('transform')
      hero.style.removeProperty('--drift')
    }
    function move({ clientX, clientY, pointerType }: PointerEvent) {
      if (reduced.matches || pointerType === 'touch') return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const positions = nodes.map(node => node.parentElement!.getBoundingClientRect())
        hero.style.setProperty('--drift', (clientX / innerWidth - .5) * 14 + 'px')
        nodes.forEach((node, i) => {
          const rect = positions[i]
          const x = clientX - rect.left - rect.width / 2
          const y = clientY - rect.top - rect.height / 2
          const distance = Math.hypot(x,y)
          const pull = 13 / (distance + 50) / (1 + distance / 400)
          node.style.transform = 'translate(' + x * pull + 'px,' + y * pull +
            'px) scale(' + (1 + .15 * Math.exp(-distance / 130)) + ')'
        })
      })
    }
    hero.addEventListener('pointermove', move)
    hero.addEventListener('pointerleave', reset)
    reduced.addEventListener('change', reset)
    return () => {
      reset()
      hero.removeEventListener('pointermove', move)
      hero.removeEventListener('pointerleave', reset)
      reduced.removeEventListener('change', reset)
    }
  }, [])
  return <>
    <nav ref={nav} className="repo-nav">
      <a href="landing.html" aria-label="ARCHON home">
        <img src="/archon.svg" alt="" />ARCHON
      </a>
      <span>Repository analyzer</span>
      <span><ShieldCheck aria-hidden="true" />Runs in your browser</span>
      <a href="landing.html"><ArrowLeft aria-hidden="true" />Home</a>
    </nav>
    {circuits.map(({path,dots,nodes}) => (
      <svg key={path} className="repo-wire" viewBox="0 0 250 370" aria-hidden="true"
        fill="var(--blue)" stroke="white" strokeWidth="1.7">
        <path d={path} fill="none" />
        <path className="wire-light" d={path} fill="none" pathLength="100" />
        {dots.map(([x,y]) => <circle key={x} cx={x} cy={y} r="3.5" />)}
        {nodes.map(([x,y,Icon]) => <g key={x} transform={'translate('+x+' '+y+')'}>
          <g className="repo-node">
            <circle r="30" />
            <Icon x={-17} y={-17} size={34} strokeWidth={1.6} />
          </g>
        </g>)}
      </svg>
    ))}
    <div className="repo-hills" aria-hidden="true" />
  </>
}
