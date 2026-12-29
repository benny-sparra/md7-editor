/**
 * Catches a screen or window that can't draw, usually because its chunk is gone: the site was
 * updated since this tab was opened. Without this, React would take the whole page away.
 */
import { RotateCw, TriangleAlert } from 'lucide-react'
import { Component, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Notice } from '@/components/ui/controls'
import { Toast } from '@/components/ui/toast'

function Failed({ floating }: { floating: boolean }) {
  const { t } = useTranslation()
  const message = (
    <>
      <p className="font-medium text-heading">{t('app.failed.title')}</p>
      <p>{t('app.failed.body')}</p>
      <Button
        className="mt-2"
        icon={<RotateCw size={16} aria-hidden />}
        onClick={() => window.location.reload()}
      >
        {t('app.failed.reload')}
      </Button>
    </>
  )
  if (floating) return <Toast tone="error">{message}</Toast>
  return (
    <Notice tone="error" role="alert" icon={<TriangleAlert size={16} aria-hidden />}>
      {message}
    </Notice>
  )
}

interface LoadBoundaryProps {
  /** Tries again when this changes, such as on moving to another screen. */
  resetKey?: string
  /** For a window, which has no place in the page: the message is a toast. */
  floating?: boolean
  children: ReactNode
}

interface LoadBoundaryState {
  failed: boolean
  /** The `resetKey` it failed under. */
  resetKey?: string
}

export class LoadBoundary extends Component<LoadBoundaryProps, LoadBoundaryState> {
  override state: LoadBoundaryState = { failed: false, resetKey: this.props.resetKey }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  static getDerivedStateFromProps({ resetKey }: LoadBoundaryProps, state: LoadBoundaryState) {
    return resetKey === state.resetKey ? null : { failed: false, resetKey }
  }

  override render() {
    if (this.state.failed) return <Failed floating={this.props.floating ?? false} />
    return this.props.children
  }
}
