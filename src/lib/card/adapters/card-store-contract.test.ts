import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { describeCardStore } from './card-store-contract'
import { FsaCardStore } from './fsa-card-store'
import { OpfsCardStore } from './opfs-card-store'
import { FakeFileSystem } from './test/fake-fs-handle'

describeCardStore('MemoryCardStore', async (files, options) => new MemoryCardStore(files, options))

for (const move of [true, false]) {
  describeCardStore(`FsaCardStore ${move ? 'with' : 'without'} move()`, (files, options) => {
    const permission = options?.writable === false ? 'prompt' : 'granted'
    return FsaCardStore.open(new FakeFileSystem(files, { move, permission }).root)
  })
}

describeCardStore('OpfsCardStore', async (files, options) => {
  const permission = options?.writable === false ? 'prompt' : 'granted'
  const opfs = new FakeFileSystem(
    files.map(([path, data]) => [`cards/demo/${path}`, data]),
    { permission },
  )
  return OpfsCardStore.openFolder('cards/demo', opfs.root)
})
