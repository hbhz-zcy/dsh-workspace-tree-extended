import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { zh } from '../src/client/locales.js'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

let React
let ReactDOM
let renderToStaticMarkup
try {
  React = require('react')
  ReactDOM = require('react-dom')
  renderToStaticMarkup = require('react-dom/server').renderToStaticMarkup
} catch {
  // Optional smoke test: the production client receives React from the host.
}

function summary(id, overrides = {}) {
  return {
    id,
    title: `Session ${id}`,
    displayTitle: `Session ${id}`,
    cwd: 'C:\\work\\app',
    origin: undefined,
    running: false,
    blank: false,
    updatedAt: 100,
    retainedBy: { mainView: 0, recentViews: 0, workspaceOperation: 0 },
    ...overrides,
  }
}

function workspace(id, path, title, sessionIds) {
  return {
    workspaceId: id,
    path,
    title,
    sessionIds,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function translate(key, params = {}) {
  return (zh[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
}

function loadBrowser() {
  const code = fs.readFileSync(path.join(root, 'lib/client.js'), 'utf8')
  let spec
  const fakeWindow = { __ModuleLoader__: { load(value) { spec = value } } }
  new Function('window', 'console', code)(fakeWindow, console)
  assert.ok(spec, 'client bundle registers a module')
  const plugin = spec.factory(name => {
    if (name === 'react') return React
    if (name === 'react-dom') return ReactDOM
    throw new Error(`unexpected external ${name}`)
  })
  let browser
  plugin.apply({
    effect(callback) { callback() },
    locale: { register() { return () => {} } },
    slots: {
      inject(_name, callback) { callback() },
      register(_options, component) {
        browser = component
        return () => {}
      },
    },
    uiWorkspace: {},
    workspaces: {},
    sessions: {},
  })
  assert.equal(typeof browser, 'function')
  return browser
}

function render(browser, view, fixture, extra) {
  globalThis.localStorage = {
    getItem() { return view === null ? null : JSON.stringify(view) },
    setItem() {},
  }
  const list = {
    ids: fixture.rows.map(row => row.id),
    byId: Object.fromEntries(fixture.rows.map(row => [row.id, row])),
    phase: 'ready',
    projectionsBySession: {},
  }
  const workspaceSnapshot = {
    items: fixture.workspaces,
    archivedSessionIds: fixture.archived ?? [],
    pinnedSessionIds: fixture.pinned ?? [],
    state: 'idle',
    phase: 'ready',
    error: null,
  }
  return renderToStaticMarkup(React.createElement(browser, {
    wide: true,
    expandSidebar() {},
    useSectionScroller: () => ({ bindScrollerRef() {} }),
    useSessions: selector => selector(list),
    useWorkspaces: selector => selector(workspaceSnapshot),
    useSessionStatus: selector => selector(new Map()),
    usePanelInfo: selector => selector({ activePanelId: null }),
    useWorkspaceAccess: () => true,
    useSessionAccess: () => true,
    t: translate,
    ...extra,
  }))
}

function fixture() {
  return {
    rows: [
      summary('s1', { retainedBy: { mainView: 1, recentViews: 0, workspaceOperation: 0 } }),
      summary('s2'),
      summary('s3'),
      summary('s4', { title: 'Loose session', cwd: undefined }),
      summary('s5'),
    ],
    workspaces: [
      workspace('w1', 'C:\\work\\app', 'Workspace A', ['s1', 's2', 's5']),
      workspace('w2', 'C:\\work\\app\\sub', 'Workspace B', ['s3']),
      workspace('w3', 'C:\\work\\other', 'Workspace C', []),
    ],
    archived: ['s5'],
  }
}

test('built client renders every grouping mode without a slot crash', { skip: React === undefined }, () => {
  const browser = loadBrowser()
  for (const mode of ['workspace', 'workspace-tree', 'workspace-tree-extended', 'flat']) {
    const html = render(browser, {
      groupBy: mode,
      orderBy: 'updated',
      archivedFilter: 'default',
      groupExpansion: { w1: true, w2: true },
      sessionOrderByAccount: {},
    }, fixture())
    if (mode === 'flat') {
      assert.ok(html.includes('Session s1'), 'flat: Sessions render')
    } else {
      assert.ok(html.includes('Workspace A'), `${mode}: Workspace A renders`)
    }
    assert.ok(!html.includes('Session s5'), `${mode}: hidden archived Session stays hidden`)
    if (mode === 'workspace-tree-extended') {
      assert.ok(html.includes('全部工作区'))
      assert.ok(html.includes('未分组'))
    }
  }
})

test('built client renders archived-only, manual, and flat views with hostile state', { skip: React === undefined }, () => {
  const browser = loadBrowser()
  const data = fixture()
  data.rows.push(summary('s6', { blank: true }))
  const html = render(browser, {
    groupBy: 'workspace-tree-extended',
    orderBy: 'manual',
    archivedFilter: 'only',
    groupExpansion: { w1: true, w2: true, s1: false },
    sessionOrderByAccount: { w1: ['missing', 's2'], w9: ['s1'], '': ['s4'] },
  }, data)
  assert.ok(html.includes('全部工作区'))
  assert.ok(html.includes('Workspace A'))
  assert.ok(!html.includes('Session s2'))
  assert.ok(html.includes('Session s5'))

  const flat = render(browser, {
    groupBy: 'flat',
    orderBy: 'manual',
    archivedFilter: 'show',
    groupExpansion: {},
    sessionOrderByAccount: {},
  }, data)
  assert.ok(flat.includes('Loose session'))
})

test('default view state is the normal Workspace Tree, not the extended root', { skip: React === undefined }, () => {
  const browser = loadBrowser()
  const html = render(browser, null, fixture())
  assert.ok(html.includes('Workspace A'))
  assert.ok(html.includes('Workspace B'))
  assert.ok(!html.includes('全部工作区'), 'the synthetic extended root is opt-in')
  assert.ok(html.includes('未分组'))
})

test('long Workspace lists show the watermark control', { skip: React === undefined }, () => {
  const browser = loadBrowser()
  const data = fixture()
  for (let index = 1; index <= 8; index++) {
    const id = `extra-${index}`
    data.rows.push(summary(id, { title: `Extra ${index}` }))
    data.workspaces[0].sessionIds.push(id)
  }
  const html = render(browser, {
    groupBy: 'workspace-tree',
    orderBy: 'updated',
    archivedFilter: 'default',
    groupExpansion: { w1: true },
    sessionOrderByAccount: {},
  }, data)
  assert.ok(html.includes('展开其余'), 'the remaining-session control renders')
  assert.ok(html.includes('展开其余 5 个会话'), 'the control counts the hidden batch')
  assert.ok(html.includes('Extra 5'), 'the first batch renders')
  assert.ok(!html.includes('Extra 6'), 'the oldest member stays behind the watermark')
})

test('non-extended modes keep folder accent color on the current Workspace only', { skip: React === undefined }, () => {
  const browser = loadBrowser()
  const html = render(browser, {
    groupBy: 'workspace-tree',
    orderBy: 'updated',
    archivedFilter: 'default',
    groupExpansion: { w1: true },
    sessionOrderByAccount: {},
  }, fixture())
  assert.equal((html.match(/class="[^"]*wt-ext-folder-active[^"]*"/g) ?? []).length, 1)
})

test('running Sessions render the animated loader instead of a solid dot', { skip: React === undefined }, () => {
  const browser = loadBrowser()
  const data = fixture()
  data.rows[0].running = true
  const html = render(browser, {
    groupBy: 'workspace-tree',
    orderBy: 'updated',
    archivedFilter: 'default',
    groupExpansion: { w1: true },
    sessionOrderByAccount: {},
  }, data)
  assert.ok(html.includes('wt-ext-spinner'), 'the ongoing loader is rendered')
  assert.ok(!/class="[^"]*wt-ext-dot-running/.test(html), 'the running dot fallback is not used')
})

test('extended virtual path folders stay neutral and only the current Workspace is accented', { skip: React === undefined }, () => {
  const browser = loadBrowser()
  const html = render(browser, {
    groupBy: 'workspace-tree-extended',
    orderBy: 'updated',
    archivedFilter: 'default',
    groupExpansion: { w1: true },
    sessionOrderByAccount: {},
  }, fixture())
  assert.equal((html.match(/class="[^"]*wt-ext-folder-active[^"]*"/g) ?? []).length, 1)
})
