import assert from 'node:assert/strict'
import test from 'node:test'
import {
  deriveWorkspaceView,
  folderKey,
  fullPathKey,
  mergeSearchResults,
  pathAncestorKeys,
  reconcileManualOrder,
  splitPathSegments,
  UNGROUPED_KEY,
  ROOT_KEY,
} from '../src/client/tree.js'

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

function listOf(rows) {
  return {
    ids: rows.map(row => row.id),
    byId: Object.fromEntries(rows.map(row => [row.id, row])),
    phase: 'ready',
    projectionsBySession: {},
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

function baseFixture() {
  const rows = [
    summary('s1', { signed: false, updatedAt: 500, retainedBy: { mainView: 1, recentViews: 0, workspaceOperation: 0 } }),
    summary('s2', { updatedAt: 400 }),
    summary('s3', { updatedAt: 300, cwd: 'C:\\work\\app\\sub' }),
    summary('s4', { title: 'Loose session', updatedAt: 200, cwd: undefined }),
    summary('s5', { updatedAt: 100 }),
    summary('s6', { title: 'Side child', origin: 'side', parentId: 's1', updatedAt: 600 }),
  ]
  const workspaces = [
    workspace('w1', 'C:\\work\\app', 'Workspace A', ['s1', 's2', 's5']),
    workspace('w2', 'C:\\work\\app\\sub', 'Workspace B', ['s3']),
    workspace('w3', 'C:\\work\\other', 'Workspace C', []),
  ]
  return { list: listOf(rows), workspaces }
}

function viewOptions(overrides = {}) {
  return {
    mode: 'workspace-tree-extended',
    list: baseFixture().list,
    workspaces: baseFixture().workspaces,
    statuses: new Map(),
    pinnedSessionIds: [],
    archivedSessionIds: [],
    archivedFilter: 'default',
    orderBy: 'updated',
    sessionOrderByAccount: {},
    groupExpansion: {},
    ...overrides,
  }
}

function flatten(node, out = []) {
  out.push(node)
  for (const child of node.children) flatten(child, out)
  return out
}

test('path parsing handles Windows, UNC, POSIX, and empty paths', () => {
  assert.deepEqual(splitPathSegments('C:\\work\\app').segments, ['C:', 'work', 'app'])
  assert.deepEqual(splitPathSegments('C:/work/app/').segments, ['C:', 'work', 'app'])
  assert.deepEqual(splitPathSegments('/home/user/app').segments, ['home', 'user', 'app'])
  assert.deepEqual(splitPathSegments('\\\\server\\share\\proj').segments, ['\\\\server\\share', 'proj'])
  assert.deepEqual(splitPathSegments('').segments, [])
  assert.equal(fullPathKey('C:\\Work\\App'), 'c:/work/app')
  assert.equal(fullPathKey('/home/user/app'), '/home/user/app')
  assert.equal(folderKey('/home'), 'folder:/home')
})

test('extended tree merges every registered Workspace under one synthetic root', () => {
  const view = deriveWorkspaceView(viewOptions())
  assert.equal(view.roots[0].kind, 'root')
  assert.equal(view.roots[0].key, ROOT_KEY)
  assert.equal(view.roots[0].expanded, true)
  assert.equal(view.roots[1].kind, 'ungrouped')
  assert.equal(view.roots[1].key, UNGROUPED_KEY)

  const nodes = flatten(view.roots[0])
  const workspaceIds = nodes.filter(node => node.kind === 'workspace').map(node => node.workspaceId)
  assert.deepEqual(workspaceIds, ['w1', 'w2', 'w3'])
  assert.ok(nodes.some(node => node.kind === 'folder' && node.label === 'C:/work'))
  assert.ok(!nodes.some(node => node.kind === 'folder' && node.label === 'C:'), 'single-child path folders are compressed')

  const a = nodes.find(node => node.workspaceId === 'w1')
  const b = nodes.find(node => node.workspaceId === 'w2')
  assert.deepEqual(a.sessions.map(session => session.id), ['s1', 's2', 's5'])
  assert.deepEqual(b.sessions.map(session => session.id), ['s3'])
  assert.equal(a.containsCurrent, true)
  assert.equal(b.containsCurrent, false)
  assert.equal(a.expanded, true, 'a Workspace with nested descendant Workspaces opens by default')
  assert.equal(b.expanded, false)

  assert.deepEqual(view.roots[1].sessions.map(session => session.id), ['s4'])
  assert.ok(!nodes.some(node => node.kind === 'workspace' && node.workspaceId === 'w3' && node.sessions.length > 0))
  assert.ok(nodes.some(node => node.workspaceId === 'w3'), 'an empty registered Workspace still appears')
})

test('grouping modes nest by nearest registered ancestor and flat keeps all visible rows', () => {
  const tree = deriveWorkspaceView(viewOptions({ mode: 'workspace-tree' }))
  const roots = tree.roots.filter(node => node.kind === 'workspace')
  assert.deepEqual(roots.map(node => node.workspaceId), ['w1', 'w3'])
  const a = roots[0]
  assert.equal(a.children.length, 1)
  assert.equal(a.children[0].workspaceId, 'w2')
  assert.equal(a.expanded, true)

  const sibling = deriveWorkspaceView(viewOptions({ mode: 'workspace' }))
  assert.deepEqual(sibling.roots.filter(node => node.kind === 'workspace').map(node => node.workspaceId), ['w1', 'w2', 'w3'])

  const flat = deriveWorkspaceView(viewOptions({ mode: 'flat' }))
  assert.deepEqual(flat.flatSessions.map(session => session.id), ['s1', 's2', 's3', 's4', 's5'])
  assert.equal(flat.roots.length, 0)
})

test('archive filters hide, show, and isolate archived Sessions and prune empty Workspaces', () => {
  const fixture = baseFixture()
  const hidden = deriveWorkspaceView(viewOptions({
    ...fixture,
    archivedSessionIds: ['s5'],
    archivedFilter: 'default',
  }))
  const hiddenA = flatten(hidden.roots[0]).find(node => node.workspaceId === 'w1')
  assert.deepEqual(hiddenA.sessions.map(session => session.id), ['s1', 's2'])

  const shown = deriveWorkspaceView(viewOptions({
    ...fixture,
    archivedSessionIds: ['s5'],
    archivedFilter: 'show',
  }))
  const shownA = flatten(shown.roots[0]).find(node => node.workspaceId === 'w1')
  assert.deepEqual(shownA.sessions.map(session => session.id), ['s1', 's2', 's5'])
  assert.equal(shownA.sessions[2].archived, true)

  const only = deriveWorkspaceView(viewOptions({
    ...fixture,
    archivedSessionIds: ['s5'],
    archivedFilter: 'only',
  }))
  const onlyNodes = flatten(only.roots[0])
  assert.deepEqual(onlyNodes.filter(node => node.kind === 'workspace').map(node => node.workspaceId), ['w1'])
  assert.deepEqual(only.roots.length, 1, 'Ungrouped is absent when it has no archived Session')
})

test('archived-only promotes children of a Workspace without archived Sessions', () => {
  const fixture = baseFixture()
  const view = deriveWorkspaceView(viewOptions({
    ...fixture,
    archivedSessionIds: ['s3'],
    archivedFilter: 'only',
  }))
  const nodes = flatten(view.roots[0])
  const workspaces = nodes.filter(node => node.kind === 'workspace')
  assert.deepEqual(workspaces.map(node => node.workspaceId), ['w2'])
  assert.equal(workspaces[0].sessions[0].id, 's3')
  const parentOfB = nodes.find(node => node.children.includes(workspaces[0]))
  assert.notEqual(parentOfB?.workspaceId, 'w1', 'the empty parent Workspace is dropped')
})

test('deleting a Workspace moves its Sessions to Ungrouped without stale-id failures', () => {
  const fixture = baseFixture()
  const workspaces = fixture.workspaces.filter(item => item.workspaceId !== 'w1')
  const view = deriveWorkspaceView(viewOptions({
    ...fixture,
    workspaces,
    sessionOrderByAccount: {
      w1: ['s2', 's1'],
      [UNGROUPED_KEY]: ['s4'],
    },
    orderBy: 'manual',
  }))
  const ungrouped = view.roots.find(node => node.kind === 'ungrouped')
  assert.deepEqual(ungrouped.sessions.map(session => session.id), ['s4', 's1', 's2', 's5'])
  const root = view.roots.find(node => node.kind === 'root')
  assert.ok(root !== undefined)
  assert.ok(!flatten(root).some(node => node.workspaceId === 'w1'))
})

test('unarchiving restores the saved manual position', () => {
  const fixture = baseFixture()
  const before = deriveWorkspaceView(viewOptions({
    ...fixture,
    orderBy: 'manual',
    archivedSessionIds: ['s5'],
    archivedFilter: 'show',
    sessionOrderByAccount: { w1: ['s2', 's1', 's5'] },
  }))
  let a = flatten(before.roots[0]).find(node => node.workspaceId === 'w1')
  assert.deepEqual(a.sessions.map(session => session.id), ['s2', 's1', 's5'])
  assert.equal(a.sessions[2].archived, true)

  const restored = deriveWorkspaceView(viewOptions({
    ...fixture,
    orderBy: 'manual',
    archivedSessionIds: [],
    archivedFilter: 'show',
    sessionOrderByAccount: { w1: ['s2', 's1', 's5'] },
  }))
  a = flatten(restored.roots[0]).find(node => node.workspaceId === 'w1')
  assert.deepEqual(a.sessions.map(session => session.id), ['s2', 's1', 's5'])
  assert.equal(a.sessions[2].archived, false)
  assert.equal(restored.accountOrders.w1.includes('s5'), true)
})

test('pins lead their partition and archived pinned Sessions do not lead', () => {
  const fixture = baseFixture()
  const view = deriveWorkspaceView(viewOptions({
    ...fixture,
    pinnedSessionIds: ['s5', 's2'],
    archivedSessionIds: ['s5'],
    archivedFilter: 'show',
  }))
  const a = flatten(view.roots[0]).find(node => node.workspaceId === 'w1')
  assert.deepEqual(a.sessions.map(session => session.id), ['s2', 's1', 's5'])
  assert.equal(a.sessions[0].pinned, true)
  assert.equal(a.sessions[2].pinned, false)
})

test('corrupt and stale state does not throw', () => {
  const fixture = baseFixture()
  const view = deriveWorkspaceView(viewOptions({
    ...fixture,
    workspaces: fixture.workspaces.map(item => ({
      ...item,
      sessionIds: [...item.sessionIds, 'missing-session', 's1'],
    })),
    list: { ...fixture.list, ids: [...fixture.list.ids, 'missing-session'] },
    groupExpansion: { w1: false, [ROOT_KEY]: true, junk: true },
    sessionOrderByAccount: { w1: ['missing-session', 's2'] },
    orderBy: 'manual',
  }))
  const a = flatten(view.roots[0]).find(node => node.workspaceId === 'w1')
  assert.deepEqual(a.sessions.map(session => session.id), ['s2', 's1', 's5'])
  assert.equal(a.expanded, false)
})

test('path ancestors and search respect the extended layout and archive filter', () => {
  const fixture = baseFixture()
  const w2 = fixture.workspaces[1]
  const keys = pathAncestorKeys(w2, fixture.workspaces)
  assert.ok(keys.has(ROOT_KEY))
  assert.ok(keys.has('w1'))
  assert.ok(keys.has(folderKey('c:/work')))
  assert.ok(keys.has('w2'))

  const merged = mergeSearchResults({
    ...fixture,
    archivedSessionIds: ['s5'],
    archivedFilter: 'default',
    query: 'session',
    remoteItems: [{ sessionId: 's5', snippet: 'archived match' }, { sessionId: 's2', snippet: 'content match' }],
  })
  assert.ok(!merged.some(row => row.id === 's5'))
  assert.equal(merged.find(row => row.id === 's2').snippet, 'content match')

  const archived = mergeSearchResults({
    ...fixture,
    archivedSessionIds: ['s5'],
    archivedFilter: 'only',
    query: 'session',
    remoteItems: [{ sessionId: 's5', snippet: 'archived match' }],
  })
  assert.deepEqual(archived.map(row => row.id), ['s5'])
  assert.equal(archived[0].snippet, 'archived match')
})

test('manual reconciliation keeps hidden archived members', () => {
  const fixture = baseFixture()
  const order = reconcileManualOrder(
    ['s1', 's2', 's5'],
    ['s2', 's5'],
    fixture.list.byId,
    { pinnedSessionIds: [], archivedSessionIds: ['s5'] },
  )
  assert.deepEqual(order, ['s2', 's5', 's1'])
})

test('a lone deep Workspace keeps its own name under one compressed virtual parent', () => {
  const fixture = {
    list: listOf([summary('s1', { cwd: 'C:\\folder1\\folder2\\test', title: 'test' })]),
    workspaces: [workspace('w1', 'C:\\folder1\\folder2\\test', 'test', ['s1'])],
  }
  const view = deriveWorkspaceView(viewOptions({
    ...fixture,
    groupExpansion: { [folderKey('c:/folder1/folder2')]: true },
  }))
  const root = view.roots.find(node => node.kind === 'root')
  assert.equal(root.children.length, 1)
  const virtualParent = root.children[0]
  assert.equal(virtualParent.kind, 'folder')
  assert.equal(virtualParent.label, 'C:/folder1/folder2')
  assert.equal(virtualParent.key, folderKey('c:/folder1/folder2'))
  assert.equal(virtualParent.children.length, 1)
  const workspaceNode = virtualParent.children[0]
  assert.equal(workspaceNode.kind, 'workspace')
  assert.equal(workspaceNode.label, 'test')
  assert.equal(workspaceNode.workspaceId, 'w1')
})

test('branching virtual parent shows its workspaces with their original names', () => {
  const paths = [
    ['v', 'C:\\Users\\computer\\.vscode', '.vscode'],
    ['d', 'C:\\Users\\computer\\.dsh', '.dsh'],
    ['dl', 'C:\\Users\\computer\\Downloads', 'Downloads'],
  ]
  const fixture = {
    list: listOf(paths.map(([id]) => summary(id, { cwd: 'C:\\Users\\computer', title: id }))),
    workspaces: paths.map(([id, path, title]) => workspace(id, path, title, [id])),
  }
  const view = deriveWorkspaceView(viewOptions({ ...fixture }))
  const root = view.roots.find(node => node.kind === 'root')
  assert.equal(root.children.length, 1)
  const virtualParent = root.children[0]
  assert.equal(virtualParent.kind, 'folder')
  assert.equal(virtualParent.label, 'C:/Users/computer')
  assert.deepEqual(virtualParent.children.map(node => node.label), ['.vscode', '.dsh', 'Downloads'])
  assert.deepEqual(virtualParent.children.map(node => node.kind), ['workspace', 'workspace', 'workspace'])
})
