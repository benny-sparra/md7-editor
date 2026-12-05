/**
 * Edit a Library sample's audio (docs/plan/sample-editing.md §6) in a modal dialog. Saving adds
 * the result to the Library as a new sample made from this one, which stays as it is, so the Sets
 * that use it don't change.
 */
import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useLibrarySampleEdit } from '@/hooks/use-sample-edit'
import type { LibrarySample } from '@/lib/workspace/types'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/controls'
import { readLoop, writeLoop } from './loop-toggle'
import { AudioEditor } from './sample-editor'
import type { AuditionController } from './types'

interface LibrarySampleEditorProps {
  sample: LibrarySample
  audition: AuditionController
  /** Called when the dialog closes without saving. */
  onClose: () => void
  /** Called with the new sample once the edit is saved; the dialog closes. */
  onSaved: (sample: LibrarySample) => void
}

export function LibrarySampleEditor({
  sample,
  audition,
  onClose,
  onSaved,
}: LibrarySampleEditorProps) {
  const { t } = useTranslation()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const edit = useLibrarySampleEdit(sample)
  const [loop, setLoop] = useState(readLoop)
  const [dirty, setDirty] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const playKey = `edit:sample:${sample.id}`

  useEffect(() => {
    const element = dialog.current
    if (!element || element.open) return
    // jsdom has no showModal.
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
  }, [])

  const close = () => {
    if (audition.state.playing === playKey) audition.actions.stop()
    dialog.current?.close?.()
    onClose()
  }
  const ask = () => {
    if (dirty) setConfirming(true)
    else close()
  }

  const save = async () => {
    const saved = await edit.actions.save()
    if (!saved) return null
    if (audition.state.playing === playKey) audition.actions.stop()
    dialog.current?.close?.()
    onSaved(saved)
    return t('library.edited', { name: saved.name })
  }

  return (
    <>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        onCancel={(event) => {
          // Escape asks first when there are edits to lose.
          event.preventDefault()
          ask()
        }}
        className="m-auto w-[min(56rem,calc(100vw-1rem))] rounded-sm border border-black/60 bg-surface p-0 text-foreground shadow-[0_18px_40px_rgb(0_0_0/0.55)] backdrop:bg-black/60"
      >
        <div className="flex items-center gap-2 border-b border-border chrome py-1.5 pr-1.5 pl-4">
          <h2 id={`${id}-title`} className="truncate text-base text-chrome-ink">
            {t('library.editTitle', { name: sample.name })}
          </h2>
          <Button
            variant="quietOnChrome"
            className="ml-auto px-1.5"
            aria-label={t('common.close')}
            icon={<X size={16} aria-hidden />}
            onClick={ask}
          />
        </div>
        <div className="p-4">
          <AudioEditor
            edit={edit}
            kind="library"
            playKey={playKey}
            trim={null}
            onSave={save}
            audition={audition}
            loop={loop}
            onLoopChange={(value) => {
              setLoop(value)
              writeLoop(value)
            }}
            onDirtyChange={setDirty}
          />
        </div>
      </dialog>
      <ConfirmDialog
        open={confirming}
        title={t('sampleEdit.confirmTitle')}
        confirmLabel={t('sampleEdit.confirmDiscard')}
        closeLabel={t('sampleEdit.confirmKeep')}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false)
          close()
        }}
      >
        {t('sampleEdit.libraryConfirmBody')}
      </ConfirmDialog>
    </>
  )
}
