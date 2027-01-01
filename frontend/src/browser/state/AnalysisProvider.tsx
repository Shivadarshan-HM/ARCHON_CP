import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { AnalysisController } from './AnalysisController'
import { createBrowserEngine } from '../engine/browserAnalysis'
import type { AnalysisEngine } from '../engine/types'

const Context = createContext<AnalysisController | null>(null)
export function AnalysisProvider({
  children,
  engine,
}: {
  children: ReactNode
  engine?: AnalysisEngine
}) {
  const [controller] = useState(() => new AnalysisController(engine ?? createBrowserEngine()))
  useEffect(() => {
    window.addEventListener('pagehide', controller.clear)
    return () => {
      window.removeEventListener('pagehide', controller.clear)
      controller.clear()
    }
  }, [controller])
  return <Context.Provider value={controller}>{children}</Context.Provider>
}
export function useAnalysis() {
  const controller = useContext(Context)
  if (!controller) throw Error('AnalysisProvider is required.')
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot)
  return {
    state,
    start: controller.start,
    clear: controller.clear,
    cancel: controller.cancel,
    select: controller.select,
  }
}
