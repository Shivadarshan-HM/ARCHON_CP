export const MIN_PASSWORD_LENGTH = 6

/**
 * Inspects URL query/hash parameters strictly for Supabase recovery error codes
 * without touching or exposing access tokens or PKCE codes.
 */
export function getRecoveryUrlError(search = '', hash = '') {
  const queryParams = new URLSearchParams(search)
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''))
  const errorCode = queryParams.get('error_code') || hashParams.get('error_code')
  const errorDesc =
    queryParams.get('error_description') || hashParams.get('error_description')
  const errorType = queryParams.get('error') || hashParams.get('error')

  if (!errorCode && !errorDesc && !errorType) {
    return null
  }
  if (errorCode === 'otp_expired') {
    return 'This password recovery link has expired. Please request a new reset email.'
  }
  if (errorDesc) {
    return errorDesc.replace(/\+/g, ' ')
  }
  return 'This password recovery link is invalid or has already been used.'
}

/**
 * Validates new password and confirmation fields according to ARCHON/Supabase rules.
 */
export function validateResetPasswordForm(password, confirmPassword) {
  if (!password || !confirmPassword) {
    return 'Please fill in both password fields.'
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.'
  }
  return null
}
