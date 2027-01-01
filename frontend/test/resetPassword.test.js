import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  getRecoveryUrlError,
  MIN_PASSWORD_LENGTH,
  validateResetPasswordForm,
} from '../src/utils/recoveryValidation.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, '../src')

test('Reset Password validation enforces required fields, min length, and match', () => {
  assert.equal(MIN_PASSWORD_LENGTH, 6)
  assert.equal(
    validateResetPasswordForm('', ''),
    'Please fill in both password fields.',
  )
  assert.equal(
    validateResetPasswordForm('abc12', 'abc12'),
    'Password must be at least 6 characters.',
  )
  assert.equal(
    validateResetPasswordForm('secret12', 'secret99'),
    'Passwords do not match.',
  )
  assert.equal(validateResetPasswordForm('secret12', 'secret12'), null)
})

test('Recovery URL inspection handles expired/invalid links without exposing tokens', () => {
  assert.equal(getRecoveryUrlError('', ''), null)
  assert.equal(getRecoveryUrlError('?code=pkce_sample_code', ''), null)
  assert.equal(
    getRecoveryUrlError('', '#access_token=tok&type=recovery'),
    null,
  )
  assert.equal(
    getRecoveryUrlError('', '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'),
    'This password recovery link has expired. Please request a new reset email.',
  )
  assert.equal(
    getRecoveryUrlError('?error=access_denied&error_description=Invalid+recovery+token', ''),
    'Invalid recovery token',
  )
})

test('ResetPasswordPage enforces Supabase recovery session validation and updatePassword flow', () => {
  const page = fs.readFileSync(
    path.join(srcDir, 'components/auth/ResetPasswordPage.tsx'),
    'utf8',
  )
  assert.ok(
    page.includes('const hasValidSession = Boolean(session) && !urlRecoveryError'),
    'Must validate active Supabase session before allowing password update',
  )
  assert.ok(
    page.includes('await updatePassword(password)'),
    'Must invoke existing AuthContext updatePassword handler',
  )
  assert.ok(
    !page.includes('access_token'),
    'Must never read or render raw access_token strings in UI',
  )
})
