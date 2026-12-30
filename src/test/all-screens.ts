/**
 * Loads every screen before a file's tests start. The app fetches a screen when it is first shown,
 * and in a test run that means compiling it, so whichever test got there first had that to wait for
 * as well: seconds on a busy computer, against a limit of one. Import it in tests that render `App`.
 * Screens still arrive through `Suspense`, a moment after they are asked for.
 */
import '@/components/gated/gated-screen'
import '@/components/kit/kit-screen'
import '@/components/params/params-screen'
import '@/components/patches/patches-screen'
import '@/components/patches/sound-design'
import '@/components/samples/import-dialog'
import '@/components/samples/samples-screen'
import '@/components/screen/screen-mirror-window'
import '@/components/sets/sets-screen'
