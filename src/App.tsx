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
import Expenses from './pages/Expenses'
import Quotes from './pages/Quotes'
import QuoteView from './pages/QuoteView'
import More from './pages/More'
import SharedInvoice from './pages/SharedInvoice'
import SharedQuote from './pages/SharedQuote'
import { PageLoader } from './components/ui'

// Charts (Recharts) load only when Insights is opened.
const Insights = lazy(() => import('./pages/Insights'))
// Only for whoever has an idea bank, so nobody else downloads it.
const Ideas = lazy(() => import('./pages/Ideas'))

// Keyed by id so moving between invoices (or new → edit) starts with fresh state.
function EditorRoute({ kind = 'invoice' }: { kind?: 'invoice' | 'quote' }) {
  const { id } = useParams()
  return <InvoiceEditor key={`${kind}-${id ?? 'new'}`} id={id} kind={kind} />
}
function ViewRoute() {
  const { id } = useParams()
  return <InvoiceView key={id} id={id!} />
}
function QuoteRoute() {
  const { id } = useParams()
  return <QuoteView key={id} id={id!} />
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
                <Route path="/q/:token" element={<SharedQuote />} />
                <Route element={<AppLayout signedOutHome={<Landing />} />}>
                  <Route index element={<Dashboard />} />
                  <Route path="invoices" element={<Invoices />} />
                  <Route path="invoices/new" element={<EditorRoute />} />
                  <Route path="recurring" element={<Recurring />} />
                  <Route path="invoices/:id" element={<ViewRoute />} />
                  <Route path="invoices/:id/edit" element={<EditorRoute />} />
                  <Route path="quotes" element={<Quotes />} />
                  <Route path="quotes/new" element={<EditorRoute kind="quote" />} />
                  <Route path="quotes/:id" element={<QuoteRoute />} />
                  <Route path="quotes/:id/edit" element={<EditorRoute kind="quote" />} />
                  <Route
                    path="insights"
                    element={
                      <Suspense fallback={<PageLoader />}>
                        <Insights />
                      </Suspense>
                    }
                  />
                  <Route
                    path="ideas"
                    element={
                      <Suspense fallback={<PageLoader />}>
                        <Ideas />
                      </Suspense>
                    }
                  />
                  <Route path="clients" element={<Clients />} />
                  <Route path="expenses" element={<Expenses />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="more" element={<More />} />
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
