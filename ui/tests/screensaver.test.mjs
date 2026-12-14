import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Playlist } from '../src/features/screensaver/playback.ts'

const items = ['a', 'b', 'c', 'd'].map((url) => ({ name: url, url, type: 'image/jpeg' }))

test('preload preserva a ordem, sem repetir na volta ou ao atualizar a pasta', () => {
  const queue = new Playlist()
  let last
  for (let round = 0; round < 25; round++) {
    const seen = new Set()
    for (let index = 0; index < items.length; index++) {
      queue.update(items)
      const preview = queue.peek(last)
      queue.update(items)
      const next = queue.take(last)
      assert.equal(preview.url, next.url)
      assert.notEqual(next.url, last)
      seen.add(next.url)
      last = next.url
    }
    assert.equal(seen.size, items.length)
  }
})

test('remoção, inclusão durante a reprodução e arquivos com erro', () => {
  const queue = new Playlist()
  queue.update(items.slice(0, 2))
  const first = queue.take()
  queue.update([first, items[2]])
  assert.equal(queue.take(first.url).url, items[2].url)
  queue.fail(first.url)
  queue.update([first, items[2]])
  assert.equal(queue.take().url, items[2].url)
  queue.fail(items[2].url)
  assert.equal(queue.take(), undefined)
  queue.update([items[3]])
  assert.equal(queue.take().url, items[3].url)
  queue.update([])
  assert.equal(queue.take(), undefined)
})
