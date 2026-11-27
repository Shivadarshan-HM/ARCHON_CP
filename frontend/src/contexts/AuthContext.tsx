import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../services/supabase'

export interface AuthContextType {
  user: User | null
  session: Session | null
  loading: boolean
  error: string | null
  clearError: () => void
  signInWithEmail: (email: string, password: string) => Promise<{ error: Error | null }>
  signUpWithEmail: (
    email: string,
    password: string,
  ) => Promise<{ error: Error | null; needsEmailVerification: boolean }>
  signInWithGoogle: () => Promise<{ error: Error | null }>
  signOut: () => Promise<{ error: Error | null }>
  resetPasswordForEmail: (email: string) => Promise<{ error: Error | null }>
  updatePassword: (newPassword: string) => Promise<{ error: Error | null }>
  refreshSession: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const clearError = useCallback(() => {
    setError(null)
  }, [])

  useEffect(() => {
    let mounted = true

    // Restore existing session on mount
    supabase.auth
      .getSession()
      .then(({ data: { session: currentSession }, error: sessionError }) => {
        if (!mounted) return
        if (sessionError) {
          setError(sessionError.message)
        } else {
          setSession(currentSession)
          setUser(currentSession?.user ?? null)
        }
      })
      .catch((err: unknown) => {
        if (!mounted) return
        setError(err instanceof Error ? err.message : 'Failed to retrieve auth session.')
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })

    // Listen to real-time auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!mounted) return
      setSession(newSession)
      setUser(newSession?.user ?? null)
      setLoading(false)

      if (event === 'SIGNED_OUT') {
        setUser(null)
        setSession(null)
      } else if (event === 'PASSWORD_RECOVERY') {
        // Handled via route navigation to /reset-password
      }
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  const refreshSession = useCallback(async () => {
    try {
      const { data, error: refreshError } = await supabase.auth.refreshSession()
      if (refreshError) throw refreshError
      setSession(data.session)
      setUser(data.user)
    } catch (err: unknown) {
      console.warn('[ARCHON Auth] Token refresh warning:', err)
    }
  }, [])

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setError(null)
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (signInError) {
        setError(signInError.message)
        return { error: signInError }
      }
      setSession(data.session)
      setUser(data.user)
      return { error: null }
    } catch (err: unknown) {
      const e = err instanceof Error ? err : new Error('An unexpected login error occurred.')
      setError(e.message)
      return { error: e }
    }
  }, [])

  const signUpWithEmail = useCallback(async (email: string, password: string) => {
    setError(null)
    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/dashboard`,
        },
      })
      if (signUpError) {
        setError(signUpError.message)
        return { error: signUpError, needsEmailVerification: false }
      }

      // If identities is empty array, the email is already registered
      if (data.user?.identities && data.user.identities.length === 0) {
        const duplicateError = new Error('An account with this email already exists.')
        setError(duplicateError.message)
        return { error: duplicateError, needsEmailVerification: false }
      }

      // If session is null, email confirmation is required
      const needsEmailVerification = data.session === null
      if (data.session) {
        setSession(data.session)
        setUser(data.user)
      }
      return { error: null, needsEmailVerification }
    } catch (err: unknown) {
      const e = err instanceof Error ? err : new Error('An unexpected signup error occurred.')
      setError(e.message)
      return { error: e, needsEmailVerification: false }
    }
  }, [])

  const signInWithGoogle = useCallback(async () => {
    setError(null)
    try {
      const { error: oAuthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/dashboard`,
        },
      })
      if (oAuthError) {
        setError(oAuthError.message)
        return { error: oAuthError }
      }
      return { error: null }
    } catch (err: unknown) {
      const e = err instanceof Error ? err : new Error('Google OAuth failed to initialize.')
      setError(e.message)
      return { error: e }
    }
  }, [])

  const signOut = useCallback(async () => {
    setError(null)
    try {
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) {
        setError(signOutError.message)
        return { error: signOutError }
      }
      setUser(null)
      setSession(null)
      return { error: null }
    } catch (err: unknown) {
      const e = err instanceof Error ? err : new Error('Sign out failed.')
      setError(e.message)
      return { error: e }
    }
  }, [])

  const resetPasswordForEmail = useCallback(async (email: string) => {
    setError(null)
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      })
      if (resetError) {
        setError(resetError.message)
        return { error: resetError }
      }
      return { error: null }
    } catch (err: unknown) {
      const e = err instanceof Error ? err : new Error('Password reset failed.')
      setError(e.message)
      return { error: e }
    }
  }, [])

  const updatePassword = useCallback(async (newPassword: string) => {
    setError(null)
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      })
      if (updateError) {
        setError(updateError.message)
        return { error: updateError }
      }
      return { error: null }
    } catch (err: unknown) {
      const e = err instanceof Error ? err : new Error('Password update failed.')
      setError(e.message)
      return { error: e }
    }
  }, [])

  const value = useMemo(
    () => ({
      user,
      session,
      loading,
      error,
      clearError,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      signOut,
      resetPasswordForEmail,
      updatePassword,
      refreshSession,
    }),
    [
      user,
      session,
      loading,
      error,
      clearError,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      signOut,
      resetPasswordForEmail,
      updatePassword,
      refreshSession,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
