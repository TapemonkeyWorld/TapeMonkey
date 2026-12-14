import test from 'node:test'
import assert from 'node:assert/strict'
import { restoreSession } from '../session'
test('Failed reads and wallet expiry cannot silently overwrite a guest', async () => {
  const offline = () => Promise.reject(new Error('offline'))
  const expired = () => Promise.reject(Object.assign(Error('session'), { expired: true }))
  const fail = () => {
    throw Error('unexpected confirmation')
  }
  await assert.rejects(restoreSession('saved', false, offline, fail), /offline/)
  await assert.rejects(restoreSession('wallet', true, expired, fail), /session/)
  await assert.rejects(
    restoreSession('saved', false, expired, () => false),
    /session/,
  )
  assert.equal(await restoreSession('saved', false, expired, () => true), undefined)
  assert.equal(await restoreSession('saved', false, async (t) => t, fail), 'saved')
})
