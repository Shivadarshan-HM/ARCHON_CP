import type { Progress } from '../../../../phase1/input'

// Missing hardware hints use the standard profile. Never persist device data.
export function workerBudget(device: { deviceMemory?: number; hardwareConcurrency?: number }) {
  const small = (device.deviceMemory ?? 8) <= 4 || (device.hardwareConcurrency ?? 8) <= 2
  return { rawWidth: small ? 2 : 4, interval: small ? 120 : 60 }
}

export function pacedProgress(
  send: Progress,
  interval: number,
  now = () => performance.now(),
): Progress {
  let previous = '',
    last = -Infinity
  return (stage, done, total) => {
    const time = now()
    if (
      stage === previous &&
      done !== undefined &&
      done !== 0 &&
      done !== total &&
      time - last < interval
    )
      return
    previous = stage
    last = time
    send(stage, done, total)
  }
}
