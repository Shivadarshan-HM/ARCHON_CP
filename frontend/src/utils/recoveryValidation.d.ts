export declare const MIN_PASSWORD_LENGTH: number

export function getRecoveryUrlError(search?: string, hash?: string): string | null

export function validateResetPasswordForm(
  password: string,
  confirmPassword: string,
): string | null
