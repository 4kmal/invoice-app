import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useNavigate, useParams } from 'react-router'
import { AuthProvider, useAuth } from './context/AuthProvider'
import { ProfileProvider } from './context/ProfileProvider'
import { ToastProvider } from './context/ToastProvider'
import { ThemeProvider } from './context/ThemeProvider'
import { AppLayout } from './components/AppLayout'
import AuthPage from './pages/AuthPage'
import ResetPassword from './pages/ResetPassword'
import Dashboard from './pages/Dashboard'
import Invoices from './pages/Invoices'
import InvoiceEditor from './pages/InvoiceEditor'
import InvoiceView from './pages/InvoiceView'
import Clients from './pages/Clients'
import Settings from './pages/Settings'
import Recurring from './pages/Recurring'
import SharedInvoice from './pages/SharedInvoice'
import { PageLoader } from './components/ui'

// Charts (Recharts) load only when Insights is opened.
const Insights = lazy(() => import('./pages/Insights'))

// Keyed by id so moving between invoices (or new → edit) starts with fresh state.
function EditorRoute() {
  const { id } = useParams()
  return <InvoiceEditor key={id ?? 'new'} id={id} />
}
function ViewRoute() {
  const { id } = useParams()
  return <InvoiceView key={id} id={id!} />
}

/** Sends people who land from a password-reset email to the reset form. */
function RecoveryRedirect() {
  const { recovering } = useAuth()
  const navigate = useNavigate()
  useEffect(() => {
    if (recovering && window.location.pathname !== '/reset-password') navigate('/reset-password', { replace: true })
  }, [recovering, navigate])
  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <ProfileProvider>
              <RecoveryRedirect />
              <Routes>
                <Route path="/login" element={<AuthPage />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                {/* Public, no sign-in: a client opens the invoice you shared */}
                <Route path="/i/:token" element={<SharedInvoice />} />
                <Route element={<AppLayout />}>
                  <Route index element={<Dashboard />} />
                  <Route path="invoices" element={<Invoices />} />
                  <Route path="invoices/new" element={<EditorRoute />} />
                  <Route path="recurring" element={<Recurring />} />
                  <Route path="invoices/:id" element={<ViewRoute />} />
                  <Route path="invoices/:id/edit" element={<EditorRoute />} />
                  <Route
                    path="insights"
                    element={
                      <Suspense fallback={<PageLoader />}>
                        <Insights />
                      </Suspense>
                    }
                  />
                  <Route path="clients" element={<Clients />} />
                  <Route path="settings" element={<Settings />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </ProfileProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </BrowserRouter>
  )
}
