import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button, Card, EmptyState, PageLoader } from './ui'

class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <Card>
        <EmptyState
          icon={<RefreshCw className="size-5" />}
          title="This page couldn’t load"
          description="The app may have just been updated, or you may be offline. Reload the page to try again."
          action={<Button onClick={() => window.location.reload()}>Reload</Button>}
        />
      </Card>
    )
  }
}

/** A page kept in its own file, loaded when it's opened. If an update replaced that file, the browser tab reloads. */
export function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  const Page = lazy(() =>
    load().catch((err: unknown) => {
      if (window.reloadForUpdate?.()) return new Promise<never>(() => {}) // keeps the spinner until the reload
      throw err
    }),
  )
  return function LazyPage() {
    return (
      <PageBoundary>
        <Suspense fallback={<PageLoader />}>
          <Page />
        </Suspense>
      </PageBoundary>
    )
  }
}
