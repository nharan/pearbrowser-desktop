import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { ClearnetShields } = require('../electron/clearnet-shields.cjs')

// Minimal stand-in for an Electron session: captures the onBeforeRequest
// handler so the filter can be driven without launching a browser.
function fakeSession () {
  const session = {
    handlers: [],
    webRequest: {
      onBeforeRequest (fn) { session.handlers.push(fn) }
    }
  }
  return session
}

function runFilter (session, details) {
  return new Promise((resolve) => session.handlers[0](details, resolve))
}

test('clearnet shields block tracker requests and allow ordinary ones', async () => {
  const shields = new ClearnetShields({})
  const session = fakeSession()
  assert.equal(shields.attachSession(session), true)

  const tracker = await runFilter(session, {
    url: 'https://www.google-analytics.com/analytics.js',
    resourceType: 'script'
  })
  assert.equal(tracker.cancel, true)

  const ordinary = await runFilter(session, {
    url: 'https://duckduckgo.com/?q=hyperdrive',
    resourceType: 'mainFrame'
  })
  assert.equal(ordinary.cancel, undefined)
  assert.equal(shields.stats.blocked, 1)
})

test('clearnet shields ignore non-http schemes and survive matcher input it cannot parse', async () => {
  const shields = new ClearnetShields({})
  const session = fakeSession()
  shields.attachSession(session)

  for (const url of ['about:blank', 'data:text/html,hi', 'devtools://x', '']) {
    const verdict = await runFilter(session, { url, resourceType: 'subFrame' })
    assert.deepEqual(verdict, {}, `expected passthrough for ${JSON.stringify(url)}`)
  }
})

test('clearnet shields strip tracking params on top-level navigations only', async () => {
  const shields = new ClearnetShields({})
  const session = fakeSession()
  shields.attachSession(session)

  const dirty = 'https://example.com/article?utm_source=news&id=7'
  const navigation = await runFilter(session, { url: dirty, resourceType: 'mainFrame' })
  assert.ok(navigation.redirectURL, 'top-level navigation should be sanitized')
  assert.ok(!navigation.redirectURL.includes('utm_source'))
  assert.ok(navigation.redirectURL.includes('id=7'), 'non-tracking params must survive')

  // Subresources keep their query untouched: redirecting them can break signed
  // or nonce-bearing URLs.
  const subresource = await runFilter(session, { url: dirty, resourceType: 'image' })
  assert.equal(subresource.redirectURL, undefined)
})

test('clearnet shields attach each session once and can be disabled', async () => {
  const shields = new ClearnetShields({})
  const session = fakeSession()

  assert.equal(shields.attachSession(session), true)
  assert.equal(shields.attachSession(session), false, 'second attach must be a no-op')
  assert.equal(session.handlers.length, 1)

  shields.setEnabled(false)
  const verdict = await runFilter(session, {
    url: 'https://www.google-analytics.com/analytics.js',
    resourceType: 'script'
  })
  assert.equal(verdict.cancel, undefined, 'disabling the shield must stop blocking')
})
