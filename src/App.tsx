import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router'
import { AuthProvider } from './context/AuthProvider'
import { ProfileProvider } from './context/ProfileProvider'
import { ToastProvider } from './context/ToastProvider'
import { ThemeProvider } from './context/ThemeProvider'
import { AppLayout } from './components/AppLayout'
import AuthPage from './pages/AuthPage'
import Landing from './pages/Landing'
import ResetPassword from './pages/ResetPassword'
import { Privacy, Terms } from './pages/Legal'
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

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <ProfileProvider>
              <Routes>
                <Route path="/login" element={<AuthPage />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/terms" element={<Terms />} />
                {/* Public, no sign-in: a client opens the invoice you shared */}
                <Route path="/i/:token" element={<SharedInvoice />} />
                <Route element={<AppLayout signedOutHome={<Landing />} />}>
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
