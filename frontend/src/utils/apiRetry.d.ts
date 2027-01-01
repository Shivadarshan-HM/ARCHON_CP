export function shouldRetryColdStart(
  error: unknown,
  config?: { method?: string; __retriedColdStart?: boolean } | null,
): boolean
