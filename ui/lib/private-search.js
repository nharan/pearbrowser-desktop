// Pure helpers for the start-page web search. Keeping the provider contract in
// one framework-free module makes the destination and disclosure easy to test.

// Use DuckDuckGo's server-rendered HTML endpoint rather than the duckduckgo.com
// single-page app. Clearnet tabs render inside the browser's proxy iframe, and
// the SPA never finishes a search there: it fetches its results over XHR after
// load, and those runtime requests do not survive the proxy's URL rewriting, so
// the page renders its chrome and then reports "the server encountered an
// error". The /html/ endpoint returns complete results in the initial document,
// which is exactly what a rewriting proxy can serve, and it keeps Content
// Shield applied because the tab stays in proxy mode.
export const PRIVATE_SEARCH_PROVIDER = Object.freeze({
  name: 'DuckDuckGo',
  origin: 'https://html.duckduckgo.com/html/'
})

export function normalizePrivateSearchQuery (value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/gu, ' ').slice(0, 2048)
}

export function buildPrivateSearchUrl (value) {
  const query = normalizePrivateSearchQuery(value)
  if (!query) return null
  const url = new URL(PRIVATE_SEARCH_PROVIDER.origin)
  url.searchParams.set('q', query)
  return url.toString()
}
