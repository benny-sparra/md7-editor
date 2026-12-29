/**
 * Edit a Library sample's audio (docs/plan/sample-editing.md §6): `LibraryAudio` in a dialog of the
 * caller's, or `LibrarySampleEditor` in its own. Saving adds the result to the Library as a new
 * sample made from this one, which stays as it is, so the Sets that use it don't change.
 */
import { useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'

import { useLibrarySampleEdit } from '@/hooks/use-sample-edit'
import type { LibrarySample } from '@/lib/workspace/types'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog } from '@/components/ui/dialog'
import { readLoop, writeLoop } from './loop-toggle'
import { AudioEditor } from './sample-editor'
import type { AuditionController } from './types'

interface LibrarySampleEditorProps {
  sample: LibrarySample
  audition: AuditionController
  /** Called when the editor closes without saving. */
  onClose: () => void
  /** Called with the new sample once the edit is saved; the editor closes. */
  onSaved: (sample: LibrarySample) => void
}

export function LibraryAudio({
  sample,
  audition,
  onClose,
  onSaved,
  closeRef,
}: LibrarySampleEditorProps & {
  /** Set to this editor's close, which asks first when there are edits to lose. */
  closeRef: Ref<() => void>
}) {
  const { t } = useTranslation()
  const edit = useLibrarySampleEdit(sample)
  const [loop, setLoop] = useState(readLoop)
  const [dirty, setDirty] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const playKey = `edit:sample:${sample.id}`

  const close = () => {
    if (audition.state.playing === playKey) audition.actions.stop()
    onClose()
  }
  useImperativeHandle(closeRef, () => () => {
    if (dirty) setConfirming(true)
    else close()
  })

  const save = async () => {
    const saved = await edit.actions.save()
    if (!saved) return null
    if (audition.state.playing === playKey) audition.actions.stop()
    onSaved(saved)
    return t('library.edited', { name: saved.name })
  }

  return (
    <>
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

export function LibrarySampleEditor({
  notice,
  ...props
}: LibrarySampleEditorProps & {
  /** A toast about the sample, shown over the editor, such as why its recording stopped. */
  notice?: ReactNode
}) {
  const { t } = useTranslation()
  const closeEditor = useRef<() => void>(null)
  return (
    // The close button and Escape ask first when there are edits to lose.
    <Dialog
      title={t('library.editTitle', { name: props.sample.name })}
      onDismiss={() => closeEditor.current?.()}
      onClose={props.onClose}
      className="w-[min(56rem,calc(100vw-1rem))]"
    >
      <div className="p-4">
        <LibraryAudio {...props} closeRef={closeEditor} />
      </div>
      {notice}
    </Dialog>
  )
}
