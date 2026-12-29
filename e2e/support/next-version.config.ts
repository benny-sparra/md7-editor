/**
 * Builds the app as a later version of itself, for the update journeys (`offline.e2e.ts`): Home's
 * welcome reads differently, and the database has one more migration.
 */
import { mergeConfig, type Plugin } from 'vite'
import config from '../../vite.config.ts'

const EDITS: [file: string, find: RegExp, replacement: string][] = [
  ['/src/i18n/locales/en-GB.ts', /Welcome to the MD-7 Editor/g, 'Welcome to the next version'],
  ['/src/lib/workspace/db.ts', /\n\]\n\nlet outdated/, '\n  () => {},\n]\n\nlet outdated'],
]

const nextVersion: Plugin = {
  name: 'md7:next-version',
  enforce: 'pre',
  transform(code, id) {
    const edit = EDITS.find(([file]) => id.endsWith(file))
    if (!edit) return
    const [file, find, replacement] = edit
    const changed = code.replace(find, replacement)
    if (changed === code) throw new Error(`Nothing to change in ${file}`)
    return changed
  },
}

export default mergeConfig(config({ command: 'build', mode: 'production' }), {
  root: `${import.meta.dirname}/../..`,
  plugins: [nextVersion],
})
