import { useCallback, useEffect, useRef, type RefObject } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'

gsap.registerPlugin(ScrollTrigger)

interface UseLandingMotionOptions {
  active: boolean
  rootRef: RefObject<HTMLDivElement | null>
}

export function useLandingMotion({ active, rootRef }: UseLandingMotionOptions) {
  const lenisRef = useRef<Lenis | null>(null)

  const scrollToTarget = useCallback((rawId: string) => {
    const cleanId = rawId.replace(/^#/, '')
    const fallbackMap: Record<string, string> = {
      artifacts: 'architecture',
    }
    const target =
      document.getElementById(cleanId) ||
      (fallbackMap[cleanId] ? document.getElementById(fallbackMap[cleanId]) : null)

    if (!target) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (lenisRef.current && !reducedMotion) {
      lenisRef.current.scrollTo(target, {
        offset: -64,
        duration: 1.05,
      })
    } else {
      target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' })
    }
  }, [])

  useEffect(() => {
    const root = rootRef.current
    if (!active || !root) return

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const prefersReducedMotion = reducedMotionQuery.matches

    // Helper: prepare SVG path stroke-dash draw lengths safely
    const prepareStrokeDraw = (el: SVGGeometryElement | null) => {
      if (!el || typeof el.getTotalLength !== 'function') return 0
      const len = Math.max(120, Math.ceil(el.getTotalLength()))
      gsap.set(el, { strokeDasharray: len, strokeDashoffset: len })
      return len
    }

    let lenis: Lenis | null = null
    let tickerFn: ((time: number) => void) | null = null

    if (!prefersReducedMotion) {
      lenis = new Lenis({
        duration: 1.05,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
        wheelMultiplier: 0.95,
        touchMultiplier: 1.4,
        autoRaf: false,
      })
      lenisRef.current = lenis

      lenis.on('scroll', ScrollTrigger.update)
      tickerFn = (time: number) => {
        lenis?.raf(time * 1000)
      }
      gsap.ticker.add(tickerFn)
      gsap.ticker.lagSmoothing(0)
    }

    // Smooth anchor link clicks inside landing page without fighting browser back/forward
    const handleAnchorClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      const anchor = target?.closest('a[href^="#"]') as HTMLAnchorElement | null
      if (!anchor) return
      const href = anchor.getAttribute('href')
      if (!href || href === '#') return
      const id = href.slice(1)
      if (document.getElementById(id)) {
        e.preventDefault()
        window.history.pushState(null, '', href)
        scrollToTarget(id)
      }
    }

    const handleHashNavigation = () => {
      const hash = window.location.hash
      if (hash && hash.length > 1) {
        scrollToTarget(hash.slice(1))
      }
    }

    root.addEventListener('click', handleAnchorClick)
    window.addEventListener('popstate', handleHashNavigation)

    const mm = gsap.matchMedia(root)

    // 1. Reduced-motion branch: immediate clean visibility, zero motion blocking
    mm.add('(prefers-reduced-motion: reduce)', () => {
      gsap.set(
        root.querySelectorAll('[data-motion]'),
        {
          clearProps: 'opacity,transform,clipPath,strokeDashoffset',
          opacity: 1,
        },
      )
    })

    // 2. Active motion branch: Desktop, Tablet, and Mobile responsive parameters
    mm.add(
      {
        isDesktop: '(min-width: 1024px) and (prefers-reduced-motion: no-preference)',
        isTablet: '(min-width: 768px) and (max-width: 1023px) and (prefers-reduced-motion: no-preference)',
        isMobile: '(max-width: 767px) and (prefers-reduced-motion: no-preference)',
      },
      (context) => {
        const { isDesktop, isTablet, isMobile } = context.conditions as {
          isDesktop: boolean
          isTablet: boolean
          isMobile: boolean
        }

        const yDist = isMobile ? 14 : isTablet ? 20 : 26
        const staggerBase = isMobile ? 0.045 : isTablet ? 0.06 : 0.075
        const durScale = isMobile ? 0.85 : 1

        // -----------------------------------------------------------------
        // A. Subtle Page Shell Entrance + Sequenced Hero Entrance
        // -----------------------------------------------------------------
        const heroTl = gsap.timeline({
          defaults: { ease: 'power3.out', clearProps: 'transform,clipPath' },
        })

        heroTl.fromTo(
          root,
          { opacity: 0.92 },
          { opacity: 1, duration: 0.35, ease: 'power2.out', clearProps: 'opacity' },
          0,
        )

        const heroNav = root.querySelector('[data-motion="hero-nav"]')
        const heroEyebrow = root.querySelector('[data-motion="hero-eyebrow"]')
        const heroCta = root.querySelector('[data-motion="hero-cta"]')
        const heroLine1 = root.querySelector('[data-motion="hero-line-1"]')
        const heroLine2 = root.querySelector('[data-motion="hero-line-2"]')
        const heroHighlight = root.querySelector('[data-motion="hero-highlight"]')
        const heroPara = root.querySelector('[data-motion="hero-para"]')

        if (heroNav) {
          heroTl.from(heroNav, { opacity: 0, y: -10, duration: 0.48 * durScale, ease: 'power2.out' }, 0.02)
        }
        if (heroEyebrow) {
          heroTl.from(
            heroEyebrow,
            {
              opacity: 0,
              clipPath: 'inset(0 100% 0 0)',
              duration: 0.55 * durScale,
              ease: 'power3.out',
            },
            0.08,
          )
        }
        if (heroCta) {
          heroTl.from(heroCta, { opacity: 0, y: 8, duration: 0.45 * durScale, ease: 'power2.out' }, 0.12)
        }
        if (heroLine1) {
          heroTl.from(heroLine1, { opacity: 0, yPercent: 100, duration: 0.6 * durScale }, 0.16)
        }
        if (heroLine2) {
          heroTl.from(heroLine2, { opacity: 0, yPercent: 100, duration: 0.6 * durScale }, 0.26)
        }
        if (heroHighlight) {
          heroTl.from(
            heroHighlight,
            {
              clipPath: 'inset(0 100% 0 0)',
              duration: 0.62 * durScale,
              ease: 'power2.out',
            },
            0.34,
          )
        }
        if (heroPara) {
          heroTl.from(heroPara, { opacity: 0, y: 12, duration: 0.55 * durScale, ease: 'power2.out' }, 0.42)
        }

        // -----------------------------------------------------------------
        // B. Product Preview (#workbench)
        // -----------------------------------------------------------------
        const workbench = root.querySelector('#workbench')
        if (workbench) {
          const wbHeader = workbench.querySelectorAll('[data-motion="wb-header"] > *')
          const wbWindow = workbench.querySelector('[data-motion="wb-window"]')
          const wbSidebarItems = workbench.querySelectorAll('[data-motion="wb-sidebar-item"]')
          const wbCore = workbench.querySelector('[data-motion="wb-core"]')
          const wbLines = Array.from(
            workbench.querySelectorAll('[data-motion="wb-line"]'),
          ) as SVGGeometryElement[]
          const wbNodes = workbench.querySelectorAll('[data-motion="wb-node"]')
          const wbRightPanel = workbench.querySelector('[data-motion="wb-right-panel"]')
          const wbAccordion = workbench.querySelectorAll('[data-motion="wb-accordion-row"]')

          wbLines.forEach(prepareStrokeDraw)

          const wbTl = gsap.timeline({
            defaults: { ease: 'power3.out', clearProps: 'transform,opacity,clipPath' },
            scrollTrigger: {
              trigger: workbench,
              start: 'top 90%',
              end: 'max',
              fastScrollEnd: true,
              once: true,
            },
          })

          if (wbHeader.length) {
            wbTl.from(wbHeader, {
              opacity: 0,
              y: yDist * 0.7,
              duration: 0.62 * durScale,
              stagger: staggerBase,
            })
          }
          if (wbWindow) {
            wbTl.from(
              wbWindow,
              {
                opacity: 0,
                y: yDist,
                scale: isMobile ? 1 : 0.985,
                duration: 0.78 * durScale,
              },
              0.16,
            )
          }
          if (wbSidebarItems.length && !isMobile) {
            wbTl.from(
              wbSidebarItems,
              { opacity: 0, x: -10, duration: 0.45, stagger: 0.045, ease: 'power2.out' },
              0.3,
            )
          }
          if (wbCore) {
            wbTl.from(wbCore, { opacity: 0, scale: 0.9, duration: 0.55 * durScale }, 0.34)
          }
          if (wbLines.length) {
            wbTl.to(
              wbLines,
              { strokeDashoffset: 0, duration: 0.75 * durScale, stagger: 0.06, ease: 'power2.inOut' },
              0.42,
            )
          }
          if (wbNodes.length) {
            wbTl.from(
              wbNodes,
              { opacity: 0, scale: 0.92, y: 8, duration: 0.48 * durScale, stagger: 0.055 },
              0.48,
            )
          }
          if (wbRightPanel) {
            wbTl.from(
              wbRightPanel,
              { opacity: 0, x: isMobile ? 0 : 14, y: isMobile ? 12 : 0, duration: 0.6 * durScale },
              0.46,
            )
          }
          if (wbAccordion.length && !isMobile) {
            wbTl.from(
              wbAccordion,
              { opacity: 0, y: 8, duration: 0.42, stagger: 0.05, ease: 'power2.out' },
              0.6,
            )
          }
        }

        // -----------------------------------------------------------------
        // C. Trusted Technology Ecosystem
        // -----------------------------------------------------------------
        const ecosystem = root.querySelector('[data-motion="ecosystem"]')
        if (ecosystem) {
          const ecoHeader = ecosystem.querySelectorAll('[data-motion="eco-header"] > *')
          const ecoBadges = ecosystem.querySelectorAll('[data-motion="eco-badge"]')

          const ecoTl = gsap.timeline({
            defaults: { ease: 'power3.out', clearProps: 'transform,opacity' },
            scrollTrigger: {
              trigger: ecosystem,
              start: 'top 95%',
              end: 'max',
              fastScrollEnd: true,
              once: true,
            },
          })

          if (ecoHeader.length) {
            ecoTl.from(ecoHeader, {
              opacity: 0,
              y: yDist * 0.7,
              duration: 0.55 * durScale,
              stagger: 0.08,
            })
          }
          if (ecoBadges.length) {
            ecoTl.from(
              ecoBadges,
              {
                opacity: 0,
                y: 12,
                scale: 0.96,
                duration: 0.48 * durScale,
                stagger: staggerBase,
              },
              0.12,
            )
          }
        }

        // -----------------------------------------------------------------
        // D. Core Capabilities (#capabilities)
        // -----------------------------------------------------------------
        const capabilities = root.querySelector('#capabilities')
        if (capabilities) {
          const capIntroItems = capabilities.querySelectorAll('[data-motion="cap-intro"] > *')
          const capPanels = capabilities.querySelectorAll('[data-motion="cap-panel"]')

          const capIntroTl = gsap.timeline({
            defaults: { ease: 'power3.out', clearProps: 'transform,opacity' },
            scrollTrigger: {
              trigger: capabilities,
              start: 'top 90%',
              end: 'max',
              fastScrollEnd: true,
              once: true,
            },
          })

          if (capIntroItems.length) {
            capIntroTl.from(capIntroItems, {
              opacity: 0,
              y: yDist * 0.75,
              duration: 0.62 * durScale,
              stagger: 0.08,
            })
          }

          if (capPanels.length) {
            gsap.from(capPanels, {
              opacity: 0,
              y: yDist,
              duration: 0.68 * durScale,
              stagger: isDesktop ? 0.08 : 0.065,
              ease: 'power3.out',
              clearProps: 'transform',
              scrollTrigger: {
                trigger: capabilities,
                start: 'top 86%',
                end: 'max',
                once: true,
              },
            })
          }

          // Internal progressive micro-details inside capabilities
          const capSysLines = Array.from(
            capabilities.querySelectorAll('[data-motion="cap-sys-line"]'),
          ) as SVGGeometryElement[]
          capSysLines.forEach(prepareStrokeDraw)
          if (capSysLines.length) {
            gsap.to(capSysLines, {
              strokeDashoffset: 0,
              duration: 0.75 * durScale,
              stagger: 0.07,
              ease: 'power2.inOut',
              scrollTrigger: {
                trigger: capabilities,
                start: 'top 84%',
                end: 'max',
                once: true,
              },
            })
          }

          const capTreeRows = capabilities.querySelectorAll('[data-motion="cap-tree-row"]')
          if (capTreeRows.length && !isMobile) {
            gsap.from(capTreeRows, {
              opacity: 0,
              x: -8,
              duration: 0.42,
              stagger: 0.05,
              ease: 'power2.out',
              clearProps: 'transform',
              scrollTrigger: {
                trigger: capTreeRows[0],
                start: 'top 92%',
                end: 'max',
                once: true,
              },
            })
          }

          const capCodeLines = capabilities.querySelectorAll('[data-motion="cap-code-line"]')
          if (capCodeLines.length && !isMobile) {
            gsap.from(capCodeLines, {
              opacity: 0,
              clipPath: 'inset(0 100% 0 0)',
              duration: 0.45,
              stagger: 0.055,
              ease: 'power2.out',
              clearProps: 'clipPath',
              scrollTrigger: {
                trigger: capCodeLines[0],
                start: 'top 92%',
                end: 'max',
                once: true,
              },
            })
          }

          const capFlowItems = capabilities.querySelectorAll('[data-motion="cap-flow-step"]')
          if (capFlowItems.length && !isMobile) {
            gsap.from(capFlowItems, {
              opacity: 0,
              y: 8,
              duration: 0.42,
              stagger: 0.055,
              ease: 'power2.out',
              clearProps: 'transform',
              scrollTrigger: {
                trigger: capFlowItems[0],
                start: 'top 92%',
                end: 'max',
                once: true,
              },
            })
          }

          const capWikiItems = capabilities.querySelectorAll('[data-motion="cap-wiki-row"]')
          if (capWikiItems.length && !isMobile) {
            gsap.from(capWikiItems, {
              opacity: 0,
              y: 8,
              duration: 0.42,
              stagger: 0.05,
              ease: 'power2.out',
              clearProps: 'transform',
              scrollTrigger: {
                trigger: capWikiItems[0],
                start: 'top 92%',
                end: 'max',
                once: true,
              },
            })
          }
        }

        // -----------------------------------------------------------------
        // E. Architecture Intelligence (#architecture)
        // -----------------------------------------------------------------
        const architecture = root.querySelector('#architecture')
        if (architecture) {
          const archOrbits = architecture.querySelectorAll('[data-motion="arch-orbit"]')
          const archTiers = architecture.querySelectorAll('[data-motion="arch-tier"]')
          const archZones = architecture.querySelectorAll('[data-motion="arch-zone"]')
          const archCopyItems = architecture.querySelectorAll('[data-motion="arch-copy"] > *')
          const archChecks = architecture.querySelectorAll('[data-motion="arch-check"]')

          const archTl = gsap.timeline({
            defaults: { ease: 'power3.out', clearProps: 'transform,opacity' },
            scrollTrigger: {
              trigger: architecture,
              start: 'top 90%',
              end: 'max',
              fastScrollEnd: true,
              once: true,
            },
          })

          if (archOrbits.length) {
            archTl.from(archOrbits, { opacity: 0, scale: 0.92, duration: 0.8 * durScale, stagger: 0.1 }, 0)
          }
          if (archTiers.length) {
            archTl.from(archTiers, { opacity: 0, y: 16, duration: 0.65 * durScale, stagger: 0.1 }, 0.1)
          }
          if (archZones.length) {
            archTl.from(
              archZones,
              { opacity: 0, scale: 0.94, y: 10, duration: 0.55 * durScale, stagger: 0.07 },
              0.24,
            )
          }
          if (archCopyItems.length) {
            archTl.from(
              archCopyItems,
              { opacity: 0, y: yDist * 0.75, duration: 0.62 * durScale, stagger: 0.08 },
              0.12,
            )
          }
          if (archChecks.length) {
            archTl.from(
              archChecks,
              { opacity: 0, x: -10, duration: 0.45 * durScale, stagger: 0.055 },
              0.36,
            )
          }
        }

        // -----------------------------------------------------------------
        // F. How ARCHON Works (#workflow)
        // -----------------------------------------------------------------
        const workflow = root.querySelector('#workflow')
        if (workflow) {
          const wfHeader = workflow.querySelectorAll('[data-motion="wf-header"] > *')
          const wfWavePath = workflow.querySelector('[data-motion="wf-wave-line"]') as SVGGeometryElement | null
          const wfDots = workflow.querySelectorAll('[data-motion="wf-wave-dot"]')
          const wfStepsDesktop = workflow.querySelectorAll('[data-motion="wf-step-desktop"]')
          const wfStepsMobile = workflow.querySelectorAll('[data-motion="wf-step-mobile"]')

          prepareStrokeDraw(wfWavePath)

          const wfTl = gsap.timeline({
            defaults: { ease: 'power3.out', clearProps: 'transform,opacity' },
            scrollTrigger: {
              trigger: workflow,
              start: 'top 90%',
              end: 'max',
              fastScrollEnd: true,
              once: true,
            },
          })

          if (wfHeader.length) {
            wfTl.from(wfHeader, {
              opacity: 0,
              y: yDist * 0.75,
              duration: 0.62 * durScale,
              stagger: 0.08,
            })
          }

          if (!isMobile) {
            if (wfWavePath) {
              wfTl.to(wfWavePath, { strokeDashoffset: 0, duration: 1.15, ease: 'power2.inOut' }, 0.22)
            }
            if (wfStepsDesktop.length) {
              wfTl.from(
                wfStepsDesktop,
                { opacity: 0, y: 20, duration: 0.62, stagger: 0.085 },
                0.28,
              )
            }
            if (wfDots.length) {
              wfTl.from(
                wfDots,
                { opacity: 0, scale: 0, duration: 0.35, stagger: 0.1, ease: 'power2.out' },
                0.45,
              )
            }
          } else if (wfStepsMobile.length) {
            wfTl.from(
              wfStepsMobile,
              { opacity: 0, y: 14, duration: 0.5, stagger: 0.08 },
              0.2,
            )
          }
        }

        // -----------------------------------------------------------------
        // G. Technical Footer
        // -----------------------------------------------------------------
        const footer = root.querySelector('[data-motion="footer"]')
        if (footer) {
          const footerCta = footer.querySelector('[data-motion="footer-cta"]')
          const footerBar = footer.querySelector('[data-motion="footer-bar"]')

          const footerTl = gsap.timeline({
            defaults: { ease: 'power3.out', clearProps: 'transform,opacity' },
            scrollTrigger: {
              trigger: footer,
              start: 'top 94%',
              end: 'max',
              fastScrollEnd: true,
              once: true,
            },
          })

          if (footerCta) {
            footerTl.from(footerCta, { opacity: 0, y: yDist * 0.85, duration: 0.68 * durScale })
          }
          if (footerBar) {
            footerTl.from(footerBar, { opacity: 0, y: 12, duration: 0.55 * durScale }, 0.2)
          }
        }
      },
    )

    // Ensure ScrollTrigger calculates exact positions after fonts & DOM settle
    const refreshHandle = requestAnimationFrame(() => {
      ScrollTrigger.refresh()
    })
    document.fonts?.ready?.then(() => {
      ScrollTrigger.refresh()
    })

    return () => {
      cancelAnimationFrame(refreshHandle)
      root.removeEventListener('click', handleAnchorClick)
      window.removeEventListener('popstate', handleHashNavigation)
      mm.revert()
      if (tickerFn) {
        gsap.ticker.remove(tickerFn)
      }
      if (lenis) {
        lenis.destroy()
      }
      lenisRef.current = null
    }
  }, [active, rootRef, scrollToTarget])

  return { scrollToTarget }
}
