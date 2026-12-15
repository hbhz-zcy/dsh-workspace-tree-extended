/**
 * Pure view derivation for the extended Workspace tree.
 *
 * The functions here never mutate their inputs and never throw for stale or
 * partially delivered state: Workspace and Session snapshots can change while
 * a render is being prepared (archive, delete, restore, reconnect).
 */

/** Group key for Sessions outside every Workspace. */
export const UNGROUPED_KEY = ''
/** Browser-local order account for the flat Session list. */
export const FLAT_SESSION_ORDER_KEY = '__flat_session_order__'
/** Expansion key for the synthetic root folder of the extended tree. */
export const ROOT_KEY = '__extended_workspace_root__'
/** User-selectable grouping modes. */
export const GROUP_MODES = ['workspace', 'workspace-tree', 'workspace-tree-extended', 'flat']
/** Archived-row visibility choices. */
export const ARCHIVED_FILTERS = ['default', 'show', 'only']
/** Maximum rows returned by the search surface. */
export const SEARCH_RESULT_LIMIT = 20

/** Normalize an unknown persisted grouping value. */
export function normalizeGroupBy(value) {
  return GROUP_MODES.includes(value) ? value : 'workspace'
}

/** Normalize an unknown persisted ordering value. */
export function normalizeOrderBy(value) {
  return value === 'manual' ? 'manual' : 'updated'
}

/** Normalize an unknown persisted archived filter. */
export function normalizeArchivedFilter(value) {
  return ARCHIVED_FILTERS.includes(value) ? value : 'default'
}

/** Resolve the browser row that represents the main view's Session. */
export function currentRowSessionId(list) {
  if (list === null || typeof list !== 'object' || list.byId === null || typeof list.byId !== 'object') {
    return undefined
  }
  let session = Object.values(list.byId).find(row => ((row?.retainedBy?.mainView ?? 0) > 0))
  const seen = new Set()
  while (session !== undefined
    && (session.origin === 'subagent' || session.origin === 'side')
    && session.parentId !== undefined
    && !seen.has(session.id)) {
    seen.add(session.id)
    const parent = list.byId[session.parentId]
    if (parent === undefined) break
    session = parent
  }
  return session?.id
}

/** Resolve the browser group that owns one Session. */
export function owningGroupKey(workspaces, sessionId) {
  if (sessionId === undefined) return undefined
  return workspaces.find(workspace => workspace.sessionIds.includes(sessionId))?.workspaceId ?? UNGROUPED_KEY
}

/** Order known Session ids by current recency with a deterministic id tie-break. */
export function orderByRecency(sessionIds, summaries) {
  return sessionIds.flatMap((id) => {
    const summary = summaries?.[id]
    if (summary === undefined) return []
    return [{ id, rank: summary.updatedAt }]
  }).sort((a, b) => {
    if (a.rank !== b.rank) return b.rank - a.rank
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  }).map(member => member.id)
}

/**
 * Reconcile a browser-local manual order with current account membership.
 * Saved entries retain their relative order; new ordinary members follow by
 * recency, with new archived members after them.
 */
export function reconcileManualOrder(memberIds, savedOrder, summaries, rowState) {
  const members = new Map(memberIds.map(id => [String(id), id]))
  const included = new Set()
  const ordered = []
  for (const key of savedOrder ?? []) {
    const id = members.get(String(key))
    if (id === undefined || included.has(String(key))) continue
    ordered.push(id)
    included.add(String(key))
  }
  const archived = new Set(rowState?.archivedSessionIds ?? [])
  const pins = []
  for (const sessionId of rowState?.pinnedSessionIds ?? []) {
    const id = members.get(String(sessionId))
    if (id === undefined || included.has(String(sessionId)) || archived.has(id) || summaries?.[id] === undefined) continue
    pins.push(id)
    included.add(String(sessionId))
  }
  const ordinary = []
  const archives = []
  for (const id of orderByRecency([...members.values()].filter(id => !included.has(String(id))), summaries)) {
    if (archived.has(id)) archives.push(id)
    else ordinary.push(id)
  }
  return [...pins, ...ordered, ...ordinary, ...archives]
}

/** Keep the selected provisional New Session ahead of either base order. */
export function pinCurrentBlank(order, currentBlank) {
  if (currentBlank === undefined) return [...order]
  return [currentBlank, ...order.filter(id => id !== currentBlank)]
}

/** Whether a Session row is visible under the current archived filter. */
export function sessionVisible(session, current, archived, archivedFilter) {
  if (session === undefined || session === null) return false
  if (session.origin === 'subagent' || session.origin === 'side') return false
  if (session.blank && session.id !== current) return false
  switch (archivedFilter ?? 'default') {
    case 'default':
      return !archived.has(session.id)
    case 'show':
      return true
    case 'only':
      return archived.has(session.id)
    default:
      return false
  }
}

/** Complete flat-list membership, including archives and only the current blank. */
export function sessionMemberIds(list) {
  return visibleSessionIds(list, [], 'show')
}

/** Visible flat-list member ids in Host list order. */
export function visibleSessionIds(list, archivedSessionIds, archivedFilter) {
  const archived = new Set(archivedSessionIds ?? [])
  const current = currentRowSessionId(list)
  return (list?.ids ?? []).filter((id) => {
    const summary = list.byId?.[id]
    return summary !== undefined && sessionVisible(summary, current, archived, archivedFilter)
  })
}

/** Pending interaction kinds with dedicated row presentation. */
export function visiblePendingKind(kind) {
  return kind === 'approval' || kind === 'plan-review' || kind === 'question' ? kind : undefined
}

function runningChildCount(list, parentId, statuses) {
  const catalog = list?.projectionsBySession?.[parentId]?.values?.subagentCatalog
  if (!Array.isArray(catalog)) return 0
  return catalog.reduce((count, child) => {
    const running = statuses?.get?.(child.id)?.running ?? list?.byId?.[child.id]?.running
    return count + (running === true ? 1 : 0)
  }, 0)
}

function sessionNode(summary, list, statuses, pinned, archived) {
  const status = statuses?.get?.(summary.id)
  const pendingInteraction = visiblePendingKind(status?.pendingInteraction?.kind)
  const root = summary.cwd
  return {
    id: summary.id,
    title: summary.blank ? '' : (summary.title?.trim() || summary.displayTitle?.trim() || ''),
    blank: summary.blank === true,
    running: status?.running ?? summary.running === true,
    runningSubagentCount: runningChildCount(list, summary.id, statuses),
    completed: status?.completionUnread === true,
    failed: status?.completionFailed === true,
    pinned: !archived.has(summary.id) && pinned.has(summary.id),
    archived: archived.has(summary.id),
    updatedAt: summary.updatedAt ?? 0,
    ...(typeof root === 'string' && root !== '' ? { cwd: root } : {}),
    ...(pendingInteraction === undefined ? {} : { pendingInteraction }),
  }
}

/** Put placeholders first, then pinned rows, then the rest, preserving order. */
function sectionMembers(members, pinned, archived) {
  const placeholders = []
  const leading = []
  const rest = []
  for (const member of members) {
    if (member.blank) placeholders.push(member)
    else if (!archived.has(member.id) && pinned.has(member.id)) leading.push(member)
    else rest.push(member)
  }
  return [...placeholders, ...leading, ...rest]
}

/**
 * Compute display orders for every account (each Workspace, Ungrouped, and
 * the flat list) while preserving hidden archived members in manual orders.
 */
export function computeAccountOrders({
  list,
  workspaces,
  pinnedSessionIds,
  archivedSessionIds,
  orderBy,
  sessionOrderByAccount,
  currentBlank,
}) {
  const summaries = list?.byId ?? {}
  const rowState = { pinnedSessionIds: pinnedSessionIds ?? [], archivedSessionIds: archivedSessionIds ?? [] }
  const manual = orderBy === 'manual'
  const saved = sessionOrderByAccount ?? {}
  const orders = {}
  for (const workspace of workspaces ?? []) {
    const memberIds = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []
    const base = manual
      ? reconcileManualOrder(memberIds, saved[workspace.workspaceId], summaries, rowState)
      : orderByRecency(memberIds, summaries)
    orders[workspace.workspaceId] = pinCurrentBlank(
      base,
      currentBlank !== undefined && memberIds.includes(currentBlank) ? currentBlank : undefined,
    )
  }
  const accounted = new Set((workspaces ?? []).flatMap(workspace => workspace.sessionIds ?? []))
  const ungroupedIds = (list?.ids ?? []).filter(id => summaries[id] !== undefined && !accounted.has(id))
  const ungroupedBase = manual
    ? reconcileManualOrder(ungroupedIds, saved[UNGROUPED_KEY], summaries, rowState)
    : orderByRecency(ungroupedIds, summaries)
  orders[UNGROUPED_KEY] = pinCurrentBlank(
    ungroupedBase,
    currentBlank !== undefined && ungroupedIds.includes(currentBlank) ? currentBlank : undefined,
  )
  const flatIds = sessionMemberIds(list)
  const flatBase = manual
    ? reconcileManualOrder(flatIds, saved[FLAT_SESSION_ORDER_KEY], summaries, rowState)
    : orderByRecency(flatIds, summaries)
  orders[FLAT_SESSION_ORDER_KEY] = pinCurrentBlank(flatBase, currentBlank)
  return orders
}

function buildVisibleSessionNodes(accountIds, list, statuses, pinnedSet, archivedSet, archivedFilter, current) {
  const members = []
  for (const id of accountIds ?? []) {
    const summary = list?.byId?.[id]
    if (summary === undefined) continue
    if (!sessionVisible(summary, current, archivedSet, archivedFilter)) continue
    members.push(summary)
  }
  return sectionMembers(members, pinnedSet, archivedSet).map(summary =>
    sessionNode(summary, list, statuses, pinnedSet, archivedSet))
}

/** Display label for a directory path when no Workspace title is available. */
export function workspaceLabel(cwd) {
  if (typeof cwd !== 'string' || cwd === '') return ''
  const segments = splitPathSegments(cwd).segments
  return segments.length > 0 ? segments[segments.length - 1] : cwd
}

/** Display label for one Workspace. */
export function workspaceDisplayName(workspace, defaultName = '') {
  const title = typeof workspace?.title === 'string' ? workspace.title.trim() : ''
  if (title === 'default-workspace') return defaultName || title
  if (title !== '') return title
  const label = workspaceLabel(workspace?.path)
  return label !== '' ? label : String(workspace?.workspaceId ?? '')
}

/** Path syntax detected for a Workspace directory. */
export function pathInfo(path) {
  if (typeof path !== 'string' || path === '') return { kind: 'posix', segments: [], windows: false }
  if (/^[A-Za-z]:/.test(path)) {
    const drive = path.slice(0, 2)
    const rest = path.slice(2).replace(/^[\\/]+/, '')
    return {
      kind: 'windows',
      windows: true,
      segments: [drive, ...rest.split(/[\\/]+/).filter(Boolean)],
    }
  }
  if (/^[\\/]{2}[^\\/]+[\\/]+[^\\/]+/.test(path)) {
    const rest = path.replace(/^[\\/]+/, '')
    const parts = rest.split(/[\\/]+/).filter(Boolean)
    return {
      kind: 'unc',
      windows: true,
      segments: [`\\\\${parts[0]}\\${parts[1]}`, ...parts.slice(2)],
    }
  }
  return {
    kind: 'posix',
    windows: false,
    segments: path.split('/').filter(Boolean),
  }
}

/** Split a directory path into display segments. */
export function splitPathSegments(path) {
  return pathInfo(path)
}

function canonicalSegment(segment, windows) {
  const value = String(segment)
  return windows ? value.replaceAll('\\', '/').toLowerCase() : value
}

function prefixKey(info, segments, index) {
  const parts = segments.slice(0, index + 1).map(segment => canonicalSegment(segment, info.windows))
  return info.kind === 'posix' ? `/${parts.join('/')}` : parts.join('/')
}

/** Display spelling of a path prefix, preserving case and using `/` separators. */
function displayPrefix(info, segments, index) {
  const parts = segments.slice(0, index + 1).map(segment => (
    info.windows ? String(segment).replaceAll('\\', '/') : String(segment)
  ))
  return info.kind === 'posix' ? `/${parts.join('/')}` : parts.join('/')
}

/** Stable, separator-normalized key for one complete directory path. */
export function fullPathKey(path) {
  const info = pathInfo(path)
  if (info.segments.length === 0) return info.kind === 'posix' ? '/' : ''
  return prefixKey(info, info.segments, info.segments.length - 1)
}

/** Expansion key for a virtual path folder at the given canonical prefix. */
export function folderKey(prefix) {
  return `folder:${prefix}`
}

function comparablePath(path) {
  return fullPathKey(path)
}

/** Find the nearest registered Workspace ancestor, excluding the directory itself. */
export function owningParentFolder(path, parents) {
  const child = comparablePath(path)
  let owner
  let length = -1
  for (const parent of parents ?? []) {
    const root = comparablePath(parent)
    if (root === child || root.length <= length) continue
    const contains = root === '/' ? child !== '/' && child.startsWith('/') : child.startsWith(`${root}/`)
    if (contains) {
      owner = parent
      length = root.length
    }
  }
  return owner
}

/** Nearest registered ancestor Workspace id for every Workspace. */
export function workspaceParentMap(workspaces) {
  const list = workspaces ?? []
  const paths = list.map(workspace => workspace.path)
  const byPath = new Map()
  for (const workspace of list) {
    const key = comparablePath(workspace.path)
    if (!byPath.has(key)) byPath.set(key, workspace.workspaceId)
  }
  const result = new Map()
  for (const workspace of list) {
    const parentPath = owningParentFolder(workspace.path, paths)
    result.set(workspace.workspaceId, parentPath === undefined ? undefined : byPath.get(comparablePath(parentPath)))
  }
  return result
}

/**
 * Expansion keys required to reveal one Workspace in the extended tree:
 * the synthetic root, every virtual/registered ancestor folder, and the
 * Workspace row itself.
 */
export function pathAncestorKeys(workspace, workspaces) {
  const keys = new Set([ROOT_KEY])
  if (workspace === undefined) return keys
  const info = pathInfo(workspace.path)
  const byPath = new Map()
  for (const item of workspaces ?? []) byPath.set(comparablePath(item.path), item.workspaceId)
  for (let index = 0; index < info.segments.length - 1; index++) {
    const prefix = prefixKey(info, info.segments, index)
    keys.add(byPath.get(prefix) ?? folderKey(prefix))
  }
  keys.add(workspace.workspaceId)
  return keys
}

function makeNode(kind, key, label, extra = {}) {
  return {
    kind,
    key,
    label,
    children: [],
    sessions: [],
    expanded: false,
    containsCurrent: false,
    ...extra,
  }
}

function makeWorkspaceNode(workspace, sessionsByAccount, defaultName = '') {
  return makeNode('workspace', workspace.workspaceId, workspaceDisplayName(workspace, defaultName), {
    path: workspace.path,
    workspaceId: workspace.workspaceId,
    sessions: [...(sessionsByAccount.get(workspace.workspaceId) ?? [])],
  })
}

function makeUngroupedNode(sessions, expansion) {
  return {
    ...makeNode('ungrouped', UNGROUPED_KEY, '', { sessions: [...sessions] }),
    expanded: expansion[UNGROUPED_KEY] === true,
  }
}

function markContainsCurrent(node, currentAccount) {
  let contains = node.kind === 'ungrouped'
    ? currentAccount === UNGROUPED_KEY
    : node.kind === 'workspace'
      ? currentAccount === node.workspaceId
      : false
  let total = node.sessions.length
  for (const child of node.children) {
    const childContains = markContainsCurrent(child, currentAccount)
    if (childContains) contains = true
    total += child.totalSessions ?? 0
  }
  node.containsCurrent = contains
  node.totalSessions = total
  return contains
}

function descendantHasWorkspace(node) {
  return node.children.some(child => subtreeHasWorkspace(child))
}

function annotateExpansion(node, expansion) {
  if (node.kind === 'root') node.expanded = expansion[ROOT_KEY] ?? true
  else if (node.kind === 'folder') node.expanded = expansion[node.key] ?? true
  else if (node.kind === 'workspace') node.expanded = expansion[node.key] ?? descendantHasWorkspace(node)
  else node.expanded = expansion[node.key] === true
  for (const child of node.children) annotateExpansion(child, expansion)
}

function subtreeHasWorkspace(node) {
  if (node.kind === 'workspace') return true
  return node.children.some(child => subtreeHasWorkspace(child))
}

function flattenChildren(children, archivedOnly) {
  const result = []
  for (const child of children) {
    if (child.kind === 'folder') {
      child.children = flattenChildren(child.children, archivedOnly)
      if (child.children.length > 0) result.push(child)
      continue
    }
    if (child.kind === 'workspace') {
      child.children = flattenChildren(child.children, archivedOnly)
      if (archivedOnly && child.sessions.length === 0) {
        result.push(...child.children)
        continue
      }
      result.push(child)
      continue
    }
    result.push(child)
  }
  return result
}

/**
 * Collapse single-child chains of structural folders into one virtual node.
 * Real Workspace nodes are never merged, so their names remain untouched.
 */
function compressVirtualFolders(node) {
  if (node.kind === 'folder') {
    while (node.children.length === 1 && node.children[0].kind === 'folder') {
      const child = node.children[0]
      node.key = child.key
      node.label = child.displayPath ?? child.label
      node.displayPath = child.displayPath ?? node.displayPath
      node.children = child.children
    }
  }
  node.children = node.children.map(compressVirtualFolders)
  return node
}

function buildExtendedRoot(workspaces, sessionsByAccount, archivedOnly, defaultName = '') {
  const root = makeNode('root', ROOT_KEY, '')
  const byPath = new Map()
  for (const workspace of workspaces) {
    const info = pathInfo(workspace.path)
    let parent = root
    let currentKey = ''
    for (let index = 0; index < info.segments.length; index++) {
      const segment = info.segments[index]
      const segmentKey = canonicalSegment(segment, info.windows)
      currentKey = currentKey === '' ? segmentKey : `${currentKey}/${segmentKey}`
      // POSIX prefix keys carry the leading slash used by fullPathKey.
      const lookupKey = info.kind === 'posix' ? `/${currentKey.replace(/^\//, '')}` : currentKey
      let node = byPath.get(lookupKey)
      if (node === undefined) {
        node = makeNode('folder', folderKey(lookupKey), segment, {
          displayPath: displayPrefix(info, info.segments, index),
        })
        byPath.set(lookupKey, node)
        parent.children.push(node)
      }
      parent = node
    }
    const workspaceNode = makeWorkspaceNode(workspace, sessionsByAccount, defaultName)
    workspaceNode.displayPath = info.segments.length > 0
      ? displayPrefix(info, info.segments, info.segments.length - 1)
      : workspace.path
    if (parent === root) {
      root.children.push(workspaceNode)
    } else if (parent.kind === 'folder') {
      parent.kind = 'workspace'
      parent.key = workspace.workspaceId
      parent.label = workspaceDisplayName(workspace, defaultName)
      parent.path = workspace.path
      parent.workspaceId = workspace.workspaceId
      parent.sessions = [...(sessionsByAccount.get(workspace.workspaceId) ?? [])]
    } else {
      // Two registered Workspaces share one canonical path (or a path resolves
      // to an already converted node); keep both reachable.
      parent.children.push(workspaceNode)
    }
  }
  root.children = flattenChildren(root.children, archivedOnly)
  root.children = root.children.map(compressVirtualFolders)
  return root
}

/**
 * Derive every view shape needed by the Workspace browser for one render.
 * Invalid ids, removed Workspaces, removed Sessions, and corrupt expansion
 * records are simply ignored.
 */
export function deriveWorkspaceView({
  mode,
  list,
  workspaces,
  statuses,
  pinnedSessionIds,
  archivedSessionIds,
  archivedFilter,
  orderBy,
  sessionOrderByAccount,
  groupExpansion,
  defaultWorkspaceName = '',
}) {
  const safeList = list ?? { ids: [], byId: {}, phase: 'pending', projectionsBySession: {} }
  const safeWorkspaces = Array.isArray(workspaces) ? workspaces : []
  const expansion = groupExpansion ?? {}
  const archivedSet = new Set(archivedSessionIds ?? [])
  const pinnedSet = new Set(pinnedSessionIds ?? [])
  const filter = ARCHIVED_FILTERS.includes(archivedFilter) ? archivedFilter : 'default'
  const viewMode = mode === 'flat' ? 'flat' : GROUP_MODES.includes(mode) ? mode : 'workspace'
  const current = currentRowSessionId(safeList)
  const currentBlank = current !== undefined && safeList.byId?.[current]?.blank === true ? current : undefined
  const accountOrders = computeAccountOrders({
    list: safeList,
    workspaces: safeWorkspaces,
    pinnedSessionIds,
    archivedSessionIds,
    orderBy,
    sessionOrderByAccount,
    currentBlank,
  })
  const sessionsByAccount = new Map()
  for (const workspace of safeWorkspaces) {
    sessionsByAccount.set(workspace.workspaceId,
      buildVisibleSessionNodes(accountOrders[workspace.workspaceId] ?? [], safeList, statuses, pinnedSet, archivedSet, filter, current))
  }
  const ungroupedSessions = buildVisibleSessionNodes(accountOrders[UNGROUPED_KEY] ?? [], safeList, statuses, pinnedSet, archivedSet, filter, current)
  const flatSessions = buildVisibleSessionNodes(accountOrders[FLAT_SESSION_ORDER_KEY] ?? [], safeList, statuses, pinnedSet, archivedSet, filter, current)
  const currentAccount = current === undefined ? undefined : owningGroupKey(safeWorkspaces, current)
  const archivedOnly = filter === 'only'
  let roots = []
  if (viewMode === 'workspace') {
    for (const workspace of safeWorkspaces) {
      const sessions = sessionsByAccount.get(workspace.workspaceId) ?? []
      if (archivedOnly && sessions.length === 0) continue
      roots.push({
        ...makeWorkspaceNode(workspace, sessionsByAccount, defaultWorkspaceName),
        sessions: [...sessions],
        expanded: expansion[workspace.workspaceId] === true,
      })
    }
  } else if (viewMode === 'workspace-tree') {
    const parents = workspaceParentMap(safeWorkspaces)
    const ancestorKeys = new Set([...parents.values()].filter(value => value !== undefined))
    const surviving = new Set()
    for (const workspace of safeWorkspaces) {
      const sessions = sessionsByAccount.get(workspace.workspaceId) ?? []
      if (!archivedOnly || sessions.length > 0) surviving.add(workspace.workspaceId)
    }
    const nodes = new Map()
    for (const workspace of safeWorkspaces) {
      if (!surviving.has(workspace.workspaceId)) continue
      nodes.set(workspace.workspaceId, {
        ...makeWorkspaceNode(workspace, sessionsByAccount, defaultWorkspaceName),
        expanded: expansion[workspace.workspaceId] ?? ancestorKeys.has(workspace.workspaceId),
      })
    }
    for (const workspace of safeWorkspaces) {
      const node = nodes.get(workspace.workspaceId)
      if (node === undefined) continue
      let parentId = parents.get(workspace.workspaceId)
      while (parentId !== undefined && !surviving.has(parentId)) parentId = parents.get(parentId)
      if (parentId === undefined) roots.push(node)
      else nodes.get(parentId)?.children.push(node)
    }
  } else if (viewMode === 'workspace-tree-extended') {
    const root = buildExtendedRoot(safeWorkspaces, sessionsByAccount, archivedOnly, defaultWorkspaceName)
    if (root.children.length > 0) {
      annotateExpansion(root, expansion)
      roots.push(root)
    }
  }
  for (const root of roots) markContainsCurrent(root, currentAccount)
  if (viewMode !== 'flat' && ungroupedSessions.length > 0) {
    const ungrouped = makeUngroupedNode(ungroupedSessions, expansion)
    markContainsCurrent(ungrouped, currentAccount)
    roots.push(ungrouped)
  }
  return {
    accountOrders,
    roots,
    flatSessions,
    current,
    currentBlank,
    currentAccount,
  }
}

/** Whether a Session summary can appear in search under the archive filter. */
export function searchVisible(summary, list, archivedSessionIds, archivedFilter) {
  if (summary === undefined || summary === null || summary.blank) return false
  return sessionVisible(summary, currentRowSessionId(list), new Set(archivedSessionIds ?? []), archivedFilter)
}

function searchRowFor(summary, workspaces, archivedSet, workspaceBySession, defaultName = '') {
  const workspace = workspaceBySession.get(summary.id)
  return {
    id: summary.id,
    title: summary.title?.trim() || summary.displayTitle?.trim() || '',
    workspace: workspace !== undefined ? workspaceDisplayName(workspace, defaultName) : workspaceLabel(summary.cwd),
    archived: archivedSet.has(summary.id),
    updatedAt: summary.updatedAt ?? 0,
  }
}

/** Local metadata matches, ranked by title prefix, title, Workspace/path, then Session id. */
export function searchLocalSessions({ list, workspaces, archivedSessionIds, archivedFilter, query, defaultWorkspaceName = '' }) {
  const normalized = String(query ?? '').trim().toLowerCase()
  if (normalized === '') return []
  const archivedSet = new Set(archivedSessionIds ?? [])
  const workspaceBySession = new Map()
  for (const workspace of workspaces ?? []) {
    for (const id of workspace.sessionIds ?? []) {
      if (!workspaceBySession.has(id)) workspaceBySession.set(id, workspace)
    }
  }
  const rows = []
  for (const id of list?.ids ?? []) {
    const summary = list.byId?.[id]
    if (!searchVisible(summary, list, archivedSessionIds, archivedFilter)) continue
    const workspace = workspaceBySession.get(id)
    const title = (summary.title?.trim() || summary.displayTitle?.trim() || '').toLowerCase()
    const workspaceName = (workspace !== undefined ? workspaceDisplayName(workspace, defaultWorkspaceName) : workspaceLabel(summary.cwd)).toLowerCase()
    const path = String(workspace?.path ?? summary.cwd ?? '').toLowerCase()
    if (!title.includes(normalized)
      && !workspaceName.includes(normalized)
      && !path.includes(normalized)
      && !String(id).toLowerCase().includes(normalized)) continue
    const rank = title.startsWith(normalized)
      ? 0
      : title.includes(normalized)
        ? 1
        : workspaceName.includes(normalized) || path.includes(normalized)
          ? 2
          : 3
    rows.push({ ...searchRowFor(summary, workspaces, archivedSet, workspaceBySession, defaultWorkspaceName), rank })
  }
  rows.sort((a, b) => a.rank - b.rank || b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return rows.map(({ rank, ...row }) => row)
}

/**
 * Merge local metadata matches with Host content matches that satisfy the
 * current archive filter and Session visibility rules.
 */
export function mergeSearchResults({
  list,
  workspaces,
  archivedSessionIds,
  archivedFilter,
  query,
  remoteItems = [],
  limit = SEARCH_RESULT_LIMIT,
  defaultWorkspaceName = '',
}) {
  const local = searchLocalSessions({ list, workspaces, archivedSessionIds, archivedFilter, query, defaultWorkspaceName })
  const archivedSet = new Set(archivedSessionIds ?? [])
  const workspaceBySession = new Map()
  for (const workspace of workspaces ?? []) {
    for (const id of workspace.sessionIds ?? []) {
      if (!workspaceBySession.has(id)) workspaceBySession.set(id, workspace)
    }
  }
  const byId = new Map(local.map(row => [row.id, { ...row }]))
  for (const item of remoteItems ?? []) {
    if (item === null || item === undefined) continue
    const id = item.sessionId
    const existing = byId.get(id)
    if (existing !== undefined) {
      if (typeof item.snippet === 'string' && item.snippet !== '') existing.snippet = item.snippet
      continue
    }
    const summary = list?.byId?.[id]
    if (!searchVisible(summary, list, archivedSessionIds, archivedFilter)) continue
    byId.set(id, {
      ...searchRowFor(summary, workspaces, archivedSet, workspaceBySession, defaultWorkspaceName),
      ...(typeof item.snippet === 'string' && item.snippet !== '' ? { snippet: item.snippet } : {}),
    })
  }
  return [...byId.values()].slice(0, limit)
}
