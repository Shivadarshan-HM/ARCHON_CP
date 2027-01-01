import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { ProtectedRoute } from './components/auth/ProtectedRoute'

function LandingPage() {
  useEffect(() => {
    window.location.replace('/landing/index.html')
  }, [])
  return <a href="/landing/index.html">Open ARCHON</a>
}

const Workspace = lazy(() => import('./Workspace'))
const WorkspaceHome = lazy(() => import('./WorkspaceHome'))
const GitHubCallbackPage = lazy(() => import('./components/auth/GitHubCallbackPage'))
const AuthPage = lazy(() =>
  import('./components/auth/AuthPage').then((m) => ({ default: m.AuthPage })),
)
const ForgotPasswordPage = lazy(() =>
  import('./components/auth/ForgotPasswordPage').then((m) => ({
    default: m.ForgotPasswordPage,
  })),
)
const ResetPasswordPage = lazy(() =>
  import('./components/auth/ResetPasswordPage').then((m) => ({
    default: m.ResetPasswordPage,
  })),
)

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<div className="archon-route-loading" style={{ minHeight: '100vh', background: '#070b07' }} />}>
          <Routes>
            {/* Public Auth & Marketing Routes */}
            <Route path="/landing" element={<LandingPage />} />
            <Route path="/login" element={<AuthPage initialMode="login" />} />
            <Route path="/signup" element={<AuthPage initialMode="signup" />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            {/* Protected Workspace & GitHub OAuth Callback Routes */}
            <Route
              path="/github/callback"
              element={
                <ProtectedRoute>
                  <GitHubCallbackPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <WorkspaceHome />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard/*"
              element={
                <ProtectedRoute>
                  <WorkspaceHome />
                </ProtectedRoute>
              }
            />
            <Route
              path="/workspace/:owner/:repository/:snapshotId"
              element={
                <ProtectedRoute>
                  <Workspace />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  )
}
