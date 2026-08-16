'use strict'

/**
 * Network-level Content Shield for webview-rendered clearnet tabs.
 *
 * Proxy-mode clearnet tabs are filtered inside the Bare backend: the clearnet
 * proxy runs every subresource through ContentShield and rewrites the HTML
 * before the renderer sees it. Webview tabs never touch that proxy — the whole
 * point is that the publisher's own JS runs untouched — so the shield has to be
 * re-applied here, against Electron's session.webRequest, or direct mode would
 * silently ship an unfiltered browser.
 *
 * backend/content-shield.cjs and backend/privacy-policy.cjs are dependency-free
 * (no require() of their own), so the main process reuses the exact matcher and
 * tracking-param list the backend uses rather than forking a second ruleset.
 *
 * Not yet ported: fingerprint farbling. It has to patch page globals in the
 * main world before publisher scripts run, which an isolated-world preload
 * cannot do. Proxy mode still injects it; direct mode does not.
 */

const { ContentShield } = require('../backend/content-shield.cjs')
const { sanitizeClearnetUrl, normalizePrivacySettings } = require('../backend/privacy-policy.cjs')

class ClearnetShields {
  constructor (opts = {}) {
    this.shield = opts.shield || new ContentShield({})
    this.privacy = normalizePrivacySettings(opts.privacy || {})
    // Sessions are shared per partition, and several webviews can land on the
    // same one, so guard against installing duplicate handlers.
    this._attached = new WeakSet()
    this._blocked = 0
    this._sanitized = 0
  }

  setPrivacy (privacy) {
    this.privacy = normalizePrivacySettings(privacy || {})
  }

  setEnabled (enabled) {
    this.shield.setEnabled(enabled)
  }

  get stats () {
    return { blocked: this._blocked, sanitized: this._sanitized }
  }

  /**
   * Install the request filter on one session. Safe to call repeatedly.
   * @param {Electron.Session} session
   */
  attachSession (session) {
    if (!session || this._attached.has(session)) return false
    this._attached.add(session)

    session.webRequest.onBeforeRequest((details, callback) => {
      const url = String(details.url || '')
      if (!/^https?:/i.test(url)) return callback({})

      let verdict
      try {
        verdict = this.shield.shouldBlockUrl(url, {})
      } catch {
        // A matcher fault must not wedge navigation; fail open like the proxy.
        return callback({})
      }
      if (verdict && verdict.blocked) {
        this._blocked++
        return callback({ cancel: true })
      }

      // Strip tracking params on top-level navigations only. Redirecting a
      // subresource can break signed or nonce-bearing URLs, and the proxy
      // applies this at the document level too.
      if (details.resourceType === 'mainFrame' && this.privacy.stripTrackingParams !== false) {
        let cleaned
        try {
          cleaned = sanitizeClearnetUrl(url, this.privacy)
        } catch {
          return callback({})
        }
        if (cleaned && cleaned.url && cleaned.url !== url) {
          this._sanitized++
          return callback({ redirectURL: cleaned.url })
        }
      }

      return callback({})
    })

    return true
  }

  /**
   * Cosmetic (element hiding) CSS for a webview's document, applied per load.
   * Mirrors the proxy's cosmetic injection.
   * @param {Electron.WebContents} contents
   */
  attachCosmetics (contents) {
    if (!contents) return false
    const applyFor = () => {
      let host
      try {
        host = new URL(contents.getURL()).hostname
      } catch {
        return
      }
      let css = ''
      try {
        css = this.shield.cosmeticCssFor(host, {}) || ''
      } catch {
        return
      }
      if (css) contents.insertCSS(css).catch(() => {})
    }
    contents.on('dom-ready', applyFor)
    return true
  }
}

module.exports = { ClearnetShields }
