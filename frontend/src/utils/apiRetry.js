const COLD_START_STATUS_CODES = new Set([502, 503, 504])
const IDEMPOTENT_METHODS = new Set(['get', 'head'])

/**
 * Allows at most one retry for idempotent read requests (GET/HEAD)
 * when the backend is waking up from cold sleep (network error or 502/503/504).
 * Never retries POST/PUT/PATCH/DELETE so job submissions cannot duplicate.
 */
export function shouldRetryColdStart(error, config) {
  if (!config || config.__retriedColdStart) {
    return false
  }
  const method = String(config.method || 'get').toLowerCase()
  if (!IDEMPOTENT_METHODS.has(method)) {
    return false
  }
  const status = error?.response?.status
  if (typeof status === 'number') {
    return COLD_START_STATUS_CODES.has(status)
  }
  // Network / timeout error when container is spinning up (no HTTP response received)
  return Boolean(error) && !error?.response
}
