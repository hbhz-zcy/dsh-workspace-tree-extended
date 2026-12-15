(() => {
  // src/client/tree.js
  var UNGROUPED_KEY = "";
  var FLAT_SESSION_ORDER_KEY = "__flat_session_order__";
  var ROOT_KEY = "__extended_workspace_root__";
  var GROUP_MODES = ["workspace", "workspace-tree", "workspace-tree-extended", "flat"];
  var ARCHIVED_FILTERS = ["default", "show", "only"];
  var SEARCH_RESULT_LIMIT = 20;
  function normalizeGroupBy(value) {
    return GROUP_MODES.includes(value) ? value : "workspace";
  }
  function normalizeOrderBy(value) {
    return value === "manual" ? "manual" : "updated";
  }
  function normalizeArchivedFilter(value) {
    return ARCHIVED_FILTERS.includes(value) ? value : "default";
  }
  function currentRowSessionId(list) {
    if (list === null || typeof list !== "object" || list.byId === null || typeof list.byId !== "object") {
      return void 0;
    }
    let session = Object.values(list.byId).find((row) => (row?.retainedBy?.mainView ?? 0) > 0);
    const seen = /* @__PURE__ */ new Set();
    while (session !== void 0 && (session.origin === "subagent" || session.origin === "side") && session.parentId !== void 0 && !seen.has(session.id)) {
      seen.add(session.id);
      const parent = list.byId[session.parentId];
      if (parent === void 0) break;
      session = parent;
    }
    return session?.id;
  }
  function owningGroupKey(workspaces, sessionId) {
    if (sessionId === void 0) return void 0;
    return workspaces.find((workspace) => workspace.sessionIds.includes(sessionId))?.workspaceId ?? UNGROUPED_KEY;
  }
  function orderByRecency(sessionIds, summaries) {
    return sessionIds.flatMap((id) => {
      const summary = summaries?.[id];
      if (summary === void 0) return [];
      return [{ id, rank: summary.updatedAt }];
    }).sort((a, b) => {
      if (a.rank !== b.rank) return b.rank - a.rank;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    }).map((member) => member.id);
  }
  function reconcileManualOrder(memberIds, savedOrder, summaries, rowState) {
    const members = new Map(memberIds.map((id) => [String(id), id]));
    const included = /* @__PURE__ */ new Set();
    const ordered = [];
    for (const key of savedOrder ?? []) {
      const id = members.get(String(key));
      if (id === void 0 || included.has(String(key))) continue;
      ordered.push(id);
      included.add(String(key));
    }
    const archived = new Set(rowState?.archivedSessionIds ?? []);
    const pins = [];
    for (const sessionId of rowState?.pinnedSessionIds ?? []) {
      const id = members.get(String(sessionId));
      if (id === void 0 || included.has(String(sessionId)) || archived.has(id) || summaries?.[id] === void 0) continue;
      pins.push(id);
      included.add(String(sessionId));
    }
    const ordinary = [];
    const archives = [];
    for (const id of orderByRecency([...members.values()].filter((id2) => !included.has(String(id2))), summaries)) {
      if (archived.has(id)) archives.push(id);
      else ordinary.push(id);
    }
    return [...pins, ...ordered, ...ordinary, ...archives];
  }
  function pinCurrentBlank(order, currentBlank) {
    if (currentBlank === void 0) return [...order];
    return [currentBlank, ...order.filter((id) => id !== currentBlank)];
  }
  function sessionVisible(session, current, archived, archivedFilter) {
    if (session === void 0 || session === null) return false;
    if (session.origin === "subagent" || session.origin === "side") return false;
    if (session.blank && session.id !== current) return false;
    switch (archivedFilter ?? "default") {
      case "default":
        return !archived.has(session.id);
      case "show":
        return true;
      case "only":
        return archived.has(session.id);
      default:
        return false;
    }
  }
  function sessionMemberIds(list) {
    return visibleSessionIds(list, [], "show");
  }
  function visibleSessionIds(list, archivedSessionIds, archivedFilter) {
    const archived = new Set(archivedSessionIds ?? []);
    const current = currentRowSessionId(list);
    return (list?.ids ?? []).filter((id) => {
      const summary = list.byId?.[id];
      return summary !== void 0 && sessionVisible(summary, current, archived, archivedFilter);
    });
  }
  function visiblePendingKind(kind) {
    return kind === "approval" || kind === "plan-review" || kind === "question" ? kind : void 0;
  }
  function runningChildCount(list, parentId, statuses) {
    const catalog = list?.projectionsBySession?.[parentId]?.values?.subagentCatalog;
    if (!Array.isArray(catalog)) return 0;
    return catalog.reduce((count, child) => {
      const running = statuses?.get?.(child.id)?.running ?? list?.byId?.[child.id]?.running;
      return count + (running === true ? 1 : 0);
    }, 0);
  }
  function sessionNode(summary, list, statuses, pinned, archived) {
    const status = statuses?.get?.(summary.id);
    const pendingInteraction = visiblePendingKind(status?.pendingInteraction?.kind);
    const root = summary.cwd;
    return {
      id: summary.id,
      title: summary.blank ? "" : summary.title?.trim() || summary.displayTitle?.trim() || "",
      blank: summary.blank === true,
      running: status?.running ?? summary.running === true,
      runningSubagentCount: runningChildCount(list, summary.id, statuses),
      completed: status?.completionUnread === true,
      failed: status?.completionFailed === true,
      pinned: !archived.has(summary.id) && pinned.has(summary.id),
      archived: archived.has(summary.id),
      updatedAt: summary.updatedAt ?? 0,
      ...typeof root === "string" && root !== "" ? { cwd: root } : {},
      ...pendingInteraction === void 0 ? {} : { pendingInteraction }
    };
  }
  function sectionMembers(members, pinned, archived) {
    const placeholders = [];
    const leading = [];
    const rest = [];
    for (const member of members) {
      if (member.blank) placeholders.push(member);
      else if (!archived.has(member.id) && pinned.has(member.id)) leading.push(member);
      else rest.push(member);
    }
    return [...placeholders, ...leading, ...rest];
  }
  function computeAccountOrders({
    list,
    workspaces,
    pinnedSessionIds,
    archivedSessionIds,
    orderBy,
    sessionOrderByAccount,
    currentBlank
  }) {
    const summaries = list?.byId ?? {};
    const rowState = { pinnedSessionIds: pinnedSessionIds ?? [], archivedSessionIds: archivedSessionIds ?? [] };
    const manual = orderBy === "manual";
    const saved = sessionOrderByAccount ?? {};
    const orders = {};
    for (const workspace of workspaces ?? []) {
      const memberIds = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : [];
      const base = manual ? reconcileManualOrder(memberIds, saved[workspace.workspaceId], summaries, rowState) : orderByRecency(memberIds, summaries);
      orders[workspace.workspaceId] = pinCurrentBlank(
        base,
        currentBlank !== void 0 && memberIds.includes(currentBlank) ? currentBlank : void 0
      );
    }
    const accounted = new Set((workspaces ?? []).flatMap((workspace) => workspace.sessionIds ?? []));
    const ungroupedIds = (list?.ids ?? []).filter((id) => summaries[id] !== void 0 && !accounted.has(id));
    const ungroupedBase = manual ? reconcileManualOrder(ungroupedIds, saved[UNGROUPED_KEY], summaries, rowState) : orderByRecency(ungroupedIds, summaries);
    orders[UNGROUPED_KEY] = pinCurrentBlank(
      ungroupedBase,
      currentBlank !== void 0 && ungroupedIds.includes(currentBlank) ? currentBlank : void 0
    );
    const flatIds = sessionMemberIds(list);
    const flatBase = manual ? reconcileManualOrder(flatIds, saved[FLAT_SESSION_ORDER_KEY], summaries, rowState) : orderByRecency(flatIds, summaries);
    orders[FLAT_SESSION_ORDER_KEY] = pinCurrentBlank(flatBase, currentBlank);
    return orders;
  }
  function buildVisibleSessionNodes(accountIds, list, statuses, pinnedSet, archivedSet, archivedFilter, current) {
    const members = [];
    for (const id of accountIds ?? []) {
      const summary = list?.byId?.[id];
      if (summary === void 0) continue;
      if (!sessionVisible(summary, current, archivedSet, archivedFilter)) continue;
      members.push(summary);
    }
    return sectionMembers(members, pinnedSet, archivedSet).map((summary) => sessionNode(summary, list, statuses, pinnedSet, archivedSet));
  }
  function workspaceLabel(cwd) {
    if (typeof cwd !== "string" || cwd === "") return "";
    const segments = splitPathSegments(cwd).segments;
    return segments.length > 0 ? segments[segments.length - 1] : cwd;
  }
  function workspaceDisplayName(workspace, defaultName = "") {
    const title = typeof workspace?.title === "string" ? workspace.title.trim() : "";
    if (title === "default-workspace") return defaultName || title;
    if (title !== "") return title;
    const label = workspaceLabel(workspace?.path);
    return label !== "" ? label : String(workspace?.workspaceId ?? "");
  }
  function pathInfo(path) {
    if (typeof path !== "string" || path === "") return { kind: "posix", segments: [], windows: false };
    if (/^[A-Za-z]:/.test(path)) {
      const drive = path.slice(0, 2);
      const rest = path.slice(2).replace(/^[\\/]+/, "");
      return {
        kind: "windows",
        windows: true,
        segments: [drive, ...rest.split(/[\\/]+/).filter(Boolean)]
      };
    }
    if (/^[\\/]{2}[^\\/]+[\\/]+[^\\/]+/.test(path)) {
      const rest = path.replace(/^[\\/]+/, "");
      const parts = rest.split(/[\\/]+/).filter(Boolean);
      return {
        kind: "unc",
        windows: true,
        segments: [`\\\\${parts[0]}\\${parts[1]}`, ...parts.slice(2)]
      };
    }
    return {
      kind: "posix",
      windows: false,
      segments: path.split("/").filter(Boolean)
    };
  }
  function splitPathSegments(path) {
    return pathInfo(path);
  }
  function canonicalSegment(segment, windows) {
    const value = String(segment);
    return windows ? value.replaceAll("\\", "/").toLowerCase() : value;
  }
  function prefixKey(info, segments, index) {
    const parts = segments.slice(0, index + 1).map((segment) => canonicalSegment(segment, info.windows));
    return info.kind === "posix" ? `/${parts.join("/")}` : parts.join("/");
  }
  function displayPrefix(info, segments, index) {
    const parts = segments.slice(0, index + 1).map((segment) => info.windows ? String(segment).replaceAll("\\", "/") : String(segment));
    return info.kind === "posix" ? `/${parts.join("/")}` : parts.join("/");
  }
  function fullPathKey(path) {
    const info = pathInfo(path);
    if (info.segments.length === 0) return info.kind === "posix" ? "/" : "";
    return prefixKey(info, info.segments, info.segments.length - 1);
  }
  function folderKey(prefix) {
    return `folder:${prefix}`;
  }
  function comparablePath(path) {
    return fullPathKey(path);
  }
  function owningParentFolder(path, parents) {
    const child = comparablePath(path);
    let owner;
    let length = -1;
    for (const parent of parents ?? []) {
      const root = comparablePath(parent);
      if (root === child || root.length <= length) continue;
      const contains = root === "/" ? child !== "/" && child.startsWith("/") : child.startsWith(`${root}/`);
      if (contains) {
        owner = parent;
        length = root.length;
      }
    }
    return owner;
  }
  function workspaceParentMap(workspaces) {
    const list = workspaces ?? [];
    const paths = list.map((workspace) => workspace.path);
    const byPath = /* @__PURE__ */ new Map();
    for (const workspace of list) {
      const key = comparablePath(workspace.path);
      if (!byPath.has(key)) byPath.set(key, workspace.workspaceId);
    }
    const result = /* @__PURE__ */ new Map();
    for (const workspace of list) {
      const parentPath = owningParentFolder(workspace.path, paths);
      result.set(workspace.workspaceId, parentPath === void 0 ? void 0 : byPath.get(comparablePath(parentPath)));
    }
    return result;
  }
  function pathAncestorKeys(workspace, workspaces) {
    const keys = /* @__PURE__ */ new Set([ROOT_KEY]);
    if (workspace === void 0) return keys;
    const info = pathInfo(workspace.path);
    const byPath = /* @__PURE__ */ new Map();
    for (const item of workspaces ?? []) byPath.set(comparablePath(item.path), item.workspaceId);
    for (let index = 0; index < info.segments.length - 1; index++) {
      const prefix = prefixKey(info, info.segments, index);
      keys.add(byPath.get(prefix) ?? folderKey(prefix));
    }
    keys.add(workspace.workspaceId);
    return keys;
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
      ...extra
    };
  }
  function makeWorkspaceNode(workspace, sessionsByAccount, defaultName = "") {
    return makeNode("workspace", workspace.workspaceId, workspaceDisplayName(workspace, defaultName), {
      path: workspace.path,
      workspaceId: workspace.workspaceId,
      sessions: [...sessionsByAccount.get(workspace.workspaceId) ?? []]
    });
  }
  function makeUngroupedNode(sessions, expansion) {
    return {
      ...makeNode("ungrouped", UNGROUPED_KEY, "", { sessions: [...sessions] }),
      expanded: expansion[UNGROUPED_KEY] === true
    };
  }
  function markContainsCurrent(node, currentAccount) {
    let contains = node.kind === "ungrouped" ? currentAccount === UNGROUPED_KEY : node.kind === "workspace" ? currentAccount === node.workspaceId : false;
    let total = node.sessions.length;
    for (const child of node.children) {
      const childContains = markContainsCurrent(child, currentAccount);
      if (childContains) contains = true;
      total += child.totalSessions ?? 0;
    }
    node.containsCurrent = contains;
    node.totalSessions = total;
    return contains;
  }
  function descendantHasWorkspace(node) {
    return node.children.some((child) => subtreeHasWorkspace(child));
  }
  function annotateExpansion(node, expansion) {
    if (node.kind === "root") node.expanded = expansion[ROOT_KEY] ?? true;
    else if (node.kind === "folder") node.expanded = expansion[node.key] ?? true;
    else if (node.kind === "workspace") node.expanded = expansion[node.key] ?? descendantHasWorkspace(node);
    else node.expanded = expansion[node.key] === true;
    for (const child of node.children) annotateExpansion(child, expansion);
  }
  function subtreeHasWorkspace(node) {
    if (node.kind === "workspace") return true;
    return node.children.some((child) => subtreeHasWorkspace(child));
  }
  function flattenChildren(children, archivedOnly) {
    const result = [];
    for (const child of children) {
      if (child.kind === "folder") {
        child.children = flattenChildren(child.children, archivedOnly);
        if (child.children.length > 0) result.push(child);
        continue;
      }
      if (child.kind === "workspace") {
        child.children = flattenChildren(child.children, archivedOnly);
        if (archivedOnly && child.sessions.length === 0) {
          result.push(...child.children);
          continue;
        }
        result.push(child);
        continue;
      }
      result.push(child);
    }
    return result;
  }
  function compressVirtualFolders(node) {
    if (node.kind === "folder") {
      while (node.children.length === 1 && node.children[0].kind === "folder") {
        const child = node.children[0];
        node.key = child.key;
        node.label = child.displayPath ?? child.label;
        node.displayPath = child.displayPath ?? node.displayPath;
        node.children = child.children;
      }
    }
    node.children = node.children.map(compressVirtualFolders);
    return node;
  }
  function buildExtendedRoot(workspaces, sessionsByAccount, archivedOnly, defaultName = "") {
    const root = makeNode("root", ROOT_KEY, "");
    const byPath = /* @__PURE__ */ new Map();
    for (const workspace of workspaces) {
      const info = pathInfo(workspace.path);
      let parent = root;
      let currentKey = "";
      for (let index = 0; index < info.segments.length; index++) {
        const segment = info.segments[index];
        const segmentKey = canonicalSegment(segment, info.windows);
        currentKey = currentKey === "" ? segmentKey : `${currentKey}/${segmentKey}`;
        const lookupKey = info.kind === "posix" ? `/${currentKey.replace(/^\//, "")}` : currentKey;
        let node = byPath.get(lookupKey);
        if (node === void 0) {
          node = makeNode("folder", folderKey(lookupKey), segment, {
            displayPath: displayPrefix(info, info.segments, index)
          });
          byPath.set(lookupKey, node);
          parent.children.push(node);
        }
        parent = node;
      }
      const workspaceNode = makeWorkspaceNode(workspace, sessionsByAccount, defaultName);
      workspaceNode.displayPath = info.segments.length > 0 ? displayPrefix(info, info.segments, info.segments.length - 1) : workspace.path;
      if (parent === root) {
        root.children.push(workspaceNode);
      } else if (parent.kind === "folder") {
        parent.kind = "workspace";
        parent.key = workspace.workspaceId;
        parent.label = workspaceDisplayName(workspace, defaultName);
        parent.path = workspace.path;
        parent.workspaceId = workspace.workspaceId;
        parent.sessions = [...sessionsByAccount.get(workspace.workspaceId) ?? []];
      } else {
        parent.children.push(workspaceNode);
      }
    }
    root.children = flattenChildren(root.children, archivedOnly);
    root.children = root.children.map(compressVirtualFolders);
    return root;
  }
  function deriveWorkspaceView({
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
    defaultWorkspaceName = ""
  }) {
    const safeList = list ?? { ids: [], byId: {}, phase: "pending", projectionsBySession: {} };
    const safeWorkspaces = Array.isArray(workspaces) ? workspaces : [];
    const expansion = groupExpansion ?? {};
    const archivedSet = new Set(archivedSessionIds ?? []);
    const pinnedSet = new Set(pinnedSessionIds ?? []);
    const filter = ARCHIVED_FILTERS.includes(archivedFilter) ? archivedFilter : "default";
    const viewMode = mode === "flat" ? "flat" : GROUP_MODES.includes(mode) ? mode : "workspace";
    const current = currentRowSessionId(safeList);
    const currentBlank = current !== void 0 && safeList.byId?.[current]?.blank === true ? current : void 0;
    const accountOrders = computeAccountOrders({
      list: safeList,
      workspaces: safeWorkspaces,
      pinnedSessionIds,
      archivedSessionIds,
      orderBy,
      sessionOrderByAccount,
      currentBlank
    });
    const sessionsByAccount = /* @__PURE__ */ new Map();
    for (const workspace of safeWorkspaces) {
      sessionsByAccount.set(
        workspace.workspaceId,
        buildVisibleSessionNodes(accountOrders[workspace.workspaceId] ?? [], safeList, statuses, pinnedSet, archivedSet, filter, current)
      );
    }
    const ungroupedSessions = buildVisibleSessionNodes(accountOrders[UNGROUPED_KEY] ?? [], safeList, statuses, pinnedSet, archivedSet, filter, current);
    const flatSessions = buildVisibleSessionNodes(accountOrders[FLAT_SESSION_ORDER_KEY] ?? [], safeList, statuses, pinnedSet, archivedSet, filter, current);
    const currentAccount = current === void 0 ? void 0 : owningGroupKey(safeWorkspaces, current);
    const archivedOnly = filter === "only";
    let roots = [];
    if (viewMode === "workspace") {
      for (const workspace of safeWorkspaces) {
        const sessions = sessionsByAccount.get(workspace.workspaceId) ?? [];
        if (archivedOnly && sessions.length === 0) continue;
        roots.push({
          ...makeWorkspaceNode(workspace, sessionsByAccount, defaultWorkspaceName),
          sessions: [...sessions],
          expanded: expansion[workspace.workspaceId] === true
        });
      }
    } else if (viewMode === "workspace-tree") {
      const parents = workspaceParentMap(safeWorkspaces);
      const ancestorKeys = new Set([...parents.values()].filter((value) => value !== void 0));
      const surviving = /* @__PURE__ */ new Set();
      for (const workspace of safeWorkspaces) {
        const sessions = sessionsByAccount.get(workspace.workspaceId) ?? [];
        if (!archivedOnly || sessions.length > 0) surviving.add(workspace.workspaceId);
      }
      const nodes = /* @__PURE__ */ new Map();
      for (const workspace of safeWorkspaces) {
        if (!surviving.has(workspace.workspaceId)) continue;
        nodes.set(workspace.workspaceId, {
          ...makeWorkspaceNode(workspace, sessionsByAccount, defaultWorkspaceName),
          expanded: expansion[workspace.workspaceId] ?? ancestorKeys.has(workspace.workspaceId)
        });
      }
      for (const workspace of safeWorkspaces) {
        const node = nodes.get(workspace.workspaceId);
        if (node === void 0) continue;
        let parentId = parents.get(workspace.workspaceId);
        while (parentId !== void 0 && !surviving.has(parentId)) parentId = parents.get(parentId);
        if (parentId === void 0) roots.push(node);
        else nodes.get(parentId)?.children.push(node);
      }
    } else if (viewMode === "workspace-tree-extended") {
      const root = buildExtendedRoot(safeWorkspaces, sessionsByAccount, archivedOnly, defaultWorkspaceName);
      if (root.children.length > 0) {
        annotateExpansion(root, expansion);
        roots.push(root);
      }
    }
    for (const root of roots) markContainsCurrent(root, currentAccount);
    if (viewMode !== "flat" && ungroupedSessions.length > 0) {
      const ungrouped = makeUngroupedNode(ungroupedSessions, expansion);
      markContainsCurrent(ungrouped, currentAccount);
      roots.push(ungrouped);
    }
    return {
      accountOrders,
      roots,
      flatSessions,
      current,
      currentBlank,
      currentAccount
    };
  }
  function searchVisible(summary, list, archivedSessionIds, archivedFilter) {
    if (summary === void 0 || summary === null || summary.blank) return false;
    return sessionVisible(summary, currentRowSessionId(list), new Set(archivedSessionIds ?? []), archivedFilter);
  }
  function searchRowFor(summary, workspaces, archivedSet, workspaceBySession, defaultName = "") {
    const workspace = workspaceBySession.get(summary.id);
    return {
      id: summary.id,
      title: summary.title?.trim() || summary.displayTitle?.trim() || "",
      workspace: workspace !== void 0 ? workspaceDisplayName(workspace, defaultName) : workspaceLabel(summary.cwd),
      archived: archivedSet.has(summary.id),
      updatedAt: summary.updatedAt ?? 0
    };
  }
  function searchLocalSessions({ list, workspaces, archivedSessionIds, archivedFilter, query, defaultWorkspaceName = "" }) {
    const normalized = String(query ?? "").trim().toLowerCase();
    if (normalized === "") return [];
    const archivedSet = new Set(archivedSessionIds ?? []);
    const workspaceBySession = /* @__PURE__ */ new Map();
    for (const workspace of workspaces ?? []) {
      for (const id of workspace.sessionIds ?? []) {
        if (!workspaceBySession.has(id)) workspaceBySession.set(id, workspace);
      }
    }
    const rows = [];
    for (const id of list?.ids ?? []) {
      const summary = list.byId?.[id];
      if (!searchVisible(summary, list, archivedSessionIds, archivedFilter)) continue;
      const workspace = workspaceBySession.get(id);
      const title = (summary.title?.trim() || summary.displayTitle?.trim() || "").toLowerCase();
      const workspaceName = (workspace !== void 0 ? workspaceDisplayName(workspace, defaultWorkspaceName) : workspaceLabel(summary.cwd)).toLowerCase();
      const path = String(workspace?.path ?? summary.cwd ?? "").toLowerCase();
      if (!title.includes(normalized) && !workspaceName.includes(normalized) && !path.includes(normalized) && !String(id).toLowerCase().includes(normalized)) continue;
      const rank = title.startsWith(normalized) ? 0 : title.includes(normalized) ? 1 : workspaceName.includes(normalized) || path.includes(normalized) ? 2 : 3;
      rows.push({ ...searchRowFor(summary, workspaces, archivedSet, workspaceBySession, defaultWorkspaceName), rank });
    }
    rows.sort((a, b) => a.rank - b.rank || b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return rows.map(({ rank, ...row }) => row);
  }
  function mergeSearchResults({
    list,
    workspaces,
    archivedSessionIds,
    archivedFilter,
    query,
    remoteItems = [],
    limit = SEARCH_RESULT_LIMIT,
    defaultWorkspaceName = ""
  }) {
    const local = searchLocalSessions({ list, workspaces, archivedSessionIds, archivedFilter, query, defaultWorkspaceName });
    const archivedSet = new Set(archivedSessionIds ?? []);
    const workspaceBySession = /* @__PURE__ */ new Map();
    for (const workspace of workspaces ?? []) {
      for (const id of workspace.sessionIds ?? []) {
        if (!workspaceBySession.has(id)) workspaceBySession.set(id, workspace);
      }
    }
    const byId = new Map(local.map((row) => [row.id, { ...row }]));
    for (const item of remoteItems ?? []) {
      if (item === null || item === void 0) continue;
      const id = item.sessionId;
      const existing = byId.get(id);
      if (existing !== void 0) {
        if (typeof item.snippet === "string" && item.snippet !== "") existing.snippet = item.snippet;
        continue;
      }
      const summary = list?.byId?.[id];
      if (!searchVisible(summary, list, archivedSessionIds, archivedFilter)) continue;
      byId.set(id, {
        ...searchRowFor(summary, workspaces, archivedSet, workspaceBySession, defaultWorkspaceName),
        ...typeof item.snippet === "string" && item.snippet !== "" ? { snippet: item.snippet } : {}
      });
    }
    return [...byId.values()].slice(0, limit);
  }

  // src/client/styles.js
  var STYLES = `
.wt-ext-root {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
}
.wt-ext-root:not(.wt-ext-rail) {
  flex: none;
  max-height: 100cqh;
}
.wt-ext-header {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  padding-left: var(--dsh-sidebar-row-padding, 12px);
  margin-right: -4px;
  padding-right: 1px;
  box-sizing: border-box;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-header-search {
  margin-right: 0;
  padding-left: calc(var(--dsh-sidebar-paint-inset, 3px) + 1px);
  padding-right: 0;
  gap: 0;
}
.wt-ext-section-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 20px;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
}
.wt-ext-icon-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  padding: 0;
  background: transparent;
  cursor: pointer;
  color: var(--dsw-alias-label-secondary);
}
.wt-ext-icon-btn-small {
  width: 24px;
  height: 24px;
}
@media (hover: hover) {
  .wt-ext-icon-btn:hover {
    background: var(--dsw-alias-interactive-bg-hover);
  }
}
.wt-ext-icon-btn:focus-visible,
.wt-ext-menu-item:focus-visible,
.wt-ext-row:focus-visible,
.wt-ext-btn:focus-visible,
.wt-ext-search-clear:focus-visible,
.wt-ext-overflow-button:focus-visible,
.wt-ext-toast-action:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.wt-ext-search-row {
  flex: none;
  padding: 0 calc(var(--dsh-sidebar-row-padding, 12px) - 4px) 4px;
}
.wt-ext-search-field {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 4px;
  box-sizing: border-box;
  border: 0.5px solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
}
.wt-ext-search-inline {
  flex: 1;
  width: 100%;
  height: 32px;
  padding: 0 4px 0 0;
}
.wt-ext-search-leading {
  flex: none;
  width: 28px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-search-input::placeholder {
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-search-clear {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  padding: 0;
  background: transparent;
  cursor: pointer;
  color: var(--dsw-alias-label-secondary);
}
.wt-ext-list-area {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: visible;
}
.wt-ext-root:not(.wt-ext-rail) .wt-ext-list-area {
  display: block;
  margin-left: -4px;
  margin-right: -6px;
  padding-left: 4px;
  padding-right: 8px;
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-gutter: stable;
}
.wt-ext-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.wt-ext-row {
  display: flex;
  align-items: center;
  gap: var(--dsh-sidebar-label-gap, 6px);
  height: 32px;
  border-radius: var(--dsw-radius-md);
  border-inline: 3px solid transparent;
  background-clip: padding-box;
  box-sizing: border-box;
  padding: 0 8px;
  padding-inline-start: calc(var(--dsh-sidebar-row-padding, 12px) - 3px + var(--wt-ext-indent, 0px));
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  color: var(--dsw-alias-label-primary);
}
.wt-ext-row.wt-ext-search-row-item {
  height: auto;
  min-height: 48px;
  flex-direction: column;
  align-items: stretch;
  justify-content: center;
  gap: 0;
  padding-top: 4px;
  padding-bottom: 4px;
  border-inline: 3px solid transparent;
}
@media (hover: hover) {
  .wt-ext-row:hover {
    background-color: var(--dsw-alias-interactive-bg-hover);
  }
}
.wt-ext-row.wt-ext-selected {
  background-color: var(--dsw-alias-interactive-bg-hover);
}
.wt-ext-row.wt-ext-menu-open {
  background-color: var(--dsw-alias-interactive-bg-hover);
}
.wt-ext-row.wt-ext-drop-before {
  box-shadow: inset 0 2px 0 var(--dsw-alias-brand-primary);
}
.wt-ext-row.wt-ext-drop-after {
  box-shadow: inset 0 -2px 0 var(--dsw-alias-brand-primary);
}
.wt-ext-folder-cell {
  flex: none;
  width: 16px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-folder-active {
  color: var(--dsw-alias-state-business-primary);
}
.wt-ext-chevron {
  flex: none;
  width: 16px;
  height: 20px;
  display: none;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-chevron svg {
  transition: transform 150ms var(--ds-ease-in-out, ease);
}
.wt-ext-chevron-open svg {
  transform: rotate(90deg);
}
@media (hover: hover) {
  .wt-ext-row:hover .wt-ext-chevron {
    display: inline-flex;
  }
  .wt-ext-row.wt-ext-folder-row:hover .wt-ext-folder-cell {
    display: none;
  }
  .wt-ext-row:hover .wt-ext-row-meta,
  .wt-ext-row:focus-within .wt-ext-row-meta {
    display: none;
  }
  .wt-ext-row:hover .wt-ext-row-actions,
  .wt-ext-row:focus-within .wt-ext-row-actions,
  .wt-ext-row.wt-ext-menu-open .wt-ext-row-actions {
    display: inline-flex;
  }
}
@media (hover: none) {
  .wt-ext-row-actions {
    display: inline-flex;
  }
}
.wt-ext-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  line-height: 20px;
}
.wt-ext-virtual-label {
  opacity: 0.68;
}
.wt-ext-session-row {
  gap: 0;
}
.wt-ext-session-row .wt-ext-title {
  margin-left: var(--dsh-sidebar-label-gap, 6px);
  margin-right: 12px;
}
.wt-ext-session-row:hover .wt-ext-title,
.wt-ext-session-row.wt-ext-menu-open .wt-ext-title {
  text-overflow: clip;
}
.wt-ext-row-meta {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-time {
  flex: none;
  font-size: 10px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-pin {
  flex: none;
  width: 16px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-caption);
}
.wt-ext-row-actions {
  flex: none;
  display: none;
  align-items: center;
  gap: 2px;
  margin-left: 1px;
}
.wt-ext-dot {
  width: 10px;
  height: 10px;
  box-sizing: border-box;
  padding: 2px;
  border-radius: 50%;
  background-color: currentColor;
  background-clip: content-box;
  color: var(--dsw-alias-state-idle-primary);
}
.wt-ext-dot-running {
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-dot-waiting {
  color: var(--dsw-alias-state-warn-primary);
}
.wt-ext-dot-failed {
  color: var(--dsw-alias-state-error-primary);
}
.wt-ext-dot-done {
  color: var(--dsw-alias-state-success-primary);
}
.wt-ext-status {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.wt-ext-spinner {
  position: relative;
  display: inline-block;
  flex: none;
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-spinner-track,
.wt-ext-spinner-arc {
  position: absolute;
  box-sizing: border-box;
  border: var(--wt-ext-spinner-stroke) solid currentColor;
  border-radius: 50%;
  corner-shape: round;
}
.wt-ext-spinner-track {
  inset: var(--wt-ext-spinner-inset);
  opacity: 0.25;
}
.wt-ext-spinner-rotor {
  position: absolute;
  inset: 0;
  animation: wt-ext-state-dot-rotate 1.5s linear infinite;
  animation-delay: var(--wt-ext-spinner-phase, 0ms);
  will-change: transform;
}
.wt-ext-spinner-clip {
  position: absolute;
  top: 0;
  width: 50%;
  height: 100%;
  overflow: hidden;
}
.wt-ext-spinner-clip[data-side='left'] {
  left: 0;
}
.wt-ext-spinner-clip[data-side='right'] {
  right: 0;
}
.wt-ext-spinner-arc {
  top: var(--wt-ext-spinner-inset);
  width: calc(200% - 2 * var(--wt-ext-spinner-inset));
  height: calc(100% - 2 * var(--wt-ext-spinner-inset));
  forced-color-adjust: none;
  will-change: transform;
}
.wt-ext-spinner-clip[data-side='left'] .wt-ext-spinner-arc {
  left: var(--wt-ext-spinner-inset);
  border-color: currentColor transparent transparent currentColor;
  transform: rotate(81deg);
  animation: wt-ext-state-dot-breathe-left 1.5s ease-in-out infinite;
  animation-delay: var(--wt-ext-spinner-phase, 0ms);
}
.wt-ext-spinner-clip[data-side='right'] .wt-ext-spinner-arc {
  right: var(--wt-ext-spinner-inset);
  border-color: currentColor currentColor transparent transparent;
  transform: rotate(-81deg);
  animation: wt-ext-state-dot-breathe-right 1.5s ease-in-out infinite;
  animation-delay: var(--wt-ext-spinner-phase, 0ms);
}
@keyframes wt-ext-state-dot-rotate {
  to { transform: rotate(360deg); }
}
@keyframes wt-ext-state-dot-breathe-left {
  0%, 100% { transform: rotate(99deg); }
  50% { transform: rotate(62.5deg); }
}
@keyframes wt-ext-state-dot-breathe-right {
  0%, 100% { transform: rotate(-99deg); }
  50% { transform: rotate(-62.5deg); }
}
@media (forced-colors: active) {
  .wt-ext-spinner-clip[data-side='left'] .wt-ext-spinner-arc {
    border-color: CanvasText transparent transparent CanvasText;
  }
  .wt-ext-spinner-clip[data-side='right'] .wt-ext-spinner-arc {
    border-color: CanvasText CanvasText transparent transparent;
  }
}
@media (prefers-reduced-motion: reduce) {
  .wt-ext-spinner-rotor,
  .wt-ext-spinner-clip[data-side='left'] .wt-ext-spinner-arc,
  .wt-ext-spinner-clip[data-side='right'] .wt-ext-spinner-arc {
    animation: none;
    will-change: auto;
  }
}
.wt-ext-archived .wt-ext-title {
  color: var(--dsw-alias-label-caption);
}
.wt-ext-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 140px;
  padding: 16px;
  box-sizing: border-box;
  color: var(--dsw-alias-label-tertiary);
  text-align: center;
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-empty-action {
  border: none;
  padding: 0;
  background: transparent;
  color: var(--dsw-alias-brand-primary);
  cursor: pointer;
  font: inherit;
}
.wt-ext-loading {
  padding: 16px 12px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 13px;
}
.wt-ext-overflow-button {
  width: 100%;
  height: 28px;
  margin: 0;
  padding: 0 var(--dsh-sidebar-row-padding, 12px) 0 calc(var(--dsh-sidebar-row-padding, 12px) + 16px + var(--dsh-sidebar-label-gap, 6px) + var(--wt-ext-indent, 0px));
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  line-height: 28px;
  text-align: left;
  box-sizing: border-box;
}
.wt-ext-overflow-button:hover {
  background: transparent;
  color: var(--dsw-alias-label-secondary);
}
.wt-ext-search-heading {
  display: flex;
  align-items: center;
  min-width: 0;
}
.wt-ext-search-title {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  line-height: 20px;
}
.wt-ext-search-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin-left: calc(16px + var(--dsh-sidebar-label-gap, 6px));
  color: var(--dsw-alias-label-tertiary);
}
.wt-ext-search-workspace,
.wt-ext-search-snippet {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 17px;
}
.wt-ext-search-workspace {
  flex: none;
  max-width: 40%;
}
.wt-ext-search-snippet {
  flex: 1;
  min-width: 0;
  color: var(--dsw-alias-label-secondary);
}
.wt-ext-menu,
.wt-ext-toast {
  box-sizing: border-box;
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
}
.wt-ext-menu {
  position: fixed;
  z-index: 10000;
  min-width: 210px;
  max-height: min(70vh, 420px);
  overflow: auto;
  padding: 4px;
}
.wt-ext-menu-label {
  padding: 6px 8px 4px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 16px;
}
.wt-ext-menu-separator {
  height: 1px;
  margin: 4px 6px;
  background: var(--dsw-alias-border-l1);
}
.wt-ext-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 30px;
  padding: 4px 8px;
  box-sizing: border-box;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  text-align: left;
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-menu-item:hover:not(:disabled),
.wt-ext-menu-item:focus-visible:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
}
.wt-ext-menu-item:disabled {
  opacity: 0.45;
  cursor: default;
}
.wt-ext-menu-item.wt-ext-danger {
  color: var(--dsw-alias-state-error-primary);
}
.wt-ext-menu-item-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wt-ext-menu-check {
  flex: none;
  width: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-brand-primary);
}
.wt-ext-dialog-overlay {
  position: fixed;
  inset: 0;
  z-index: 10001;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  box-sizing: border-box;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 72%, transparent);
}
.wt-ext-dialog {
  width: min(380px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  overflow: auto;
  box-sizing: border-box;
  padding: 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
}
.wt-ext-dialog-title {
  margin: 0 0 8px;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
}
.wt-ext-dialog-body {
  margin: 0 0 12px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.wt-ext-dialog-input {
  width: 100%;
  height: 32px;
  margin: 0 0 14px;
  padding: 0 8px;
  box-sizing: border-box;
  border: 0.5px solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-sm);
  outline: none;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 20px;
}
.wt-ext-dialog-input:focus-visible {
  border-color: var(--dsw-alias-brand-primary);
}
.wt-ext-activity {
  margin: 0 0 12px;
  padding-left: 18px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.wt-ext-dialog-error {
  margin: 0 0 10px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
}
.wt-ext-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.wt-ext-btn {
  min-height: 30px;
  padding: 4px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
}
.wt-ext-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.wt-ext-btn-primary {
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-base);
}
.wt-ext-btn-primary:hover:not(:disabled) {
  background: var(--dsw-alias-brand-primary);
}
.wt-ext-btn-danger {
  border-color: var(--dsw-alias-state-error-primary);
  color: var(--dsw-alias-state-error-primary);
}
.wt-ext-toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  z-index: 10002;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(420px, calc(100vw - 32px));
  padding: 10px 14px;
  transform: translateX(-50%);
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-toast-error {
  border-color: var(--dsw-alias-state-error-primary);
}
.wt-ext-toast-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.wt-ext-toast-action {
  border: none;
  padding: 0;
  background: transparent;
  color: var(--dsw-alias-brand-primary);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  line-height: 18px;
}
.wt-ext-toast-action:hover {
  text-decoration: underline;
}
.wt-ext-rail {
  align-items: flex-start;
}
.wt-ext-rail .wt-ext-header {
  height: auto;
  padding: 0;
  margin: 0 0 12px;
}
.wt-ext-rail .wt-ext-icon-btn {
  width: 36px;
  height: 36px;
  border-radius: var(--dsw-radius-md);
  color: var(--dsw-alias-label-primary);
}
.wt-ext-rail .wt-ext-actions {
  flex-direction: column;
  gap: 0;
}
`;

  // src/client/locales.js
  var en = {
    "section.workspaces": "Workspaces",
    "section.sessions": "Sessions",
    "viewOptions.label": "View options",
    "groupBy.label": "Group by",
    "groupBy.workspace": "WorkSpace",
    "groupBy.workspaceTree": "Workspace Tree",
    "groupBy.workspaceTreeExtended": "Workspace Tree (extended)",
    "groupBy.flat": "In one list",
    "orderBy.label": "Order by",
    "orderBy.manual": "Manual",
    "orderBy.updated": "Last updated",
    "filterBy.label": "Filter sessions",
    "filter.hideArchived": "Hide archived",
    "filter.showArchived": "All conversations (show archived)",
    "filter.onlyArchived": "Archived only",
    "group.ungrouped": "Ungrouped",
    "group.root": "All workspaces",
    "group.rootHint": "All registered workspaces and their sessions, arranged by directory",
    "session.new": "New Session",
    "session.untitled": "Untitled",
    "workspace.add": "Add workspace",
    "workspace.defaultName": "Default workspace",
    "workspace.menu": "Workspace actions for {name}",
    "workspace.rename": "Rename",
    "workspace.delete": "Delete workspace",
    "workspace.archiveAll": "Archive all sessions",
    "workspace.newSession": "New Session in {name}",
    "session.menu": "Session actions for {name}",
    "session.rename": "Rename",
    "session.fork": "Fork",
    "session.copyId": "Copy Session ID",
    "session.pin": "Pin",
    "session.unpin": "Unpin",
    "session.archive": "Archive session",
    "session.unarchive": "Unarchive session",
    "session.markRead": "Mark as read",
    "session.markUnread": "Mark as unread",
    "session.openArchived": "Archived sessions cannot be opened. Unarchive it to view.",
    "search.aria": "Search sessions",
    "search.placeholder": "Search session names",
    "search.clear": "Clear search",
    "search.close": "Close search",
    "search.noMatches": "No matching sessions",
    "search.results": "Search results",
    "search.pending": "Searching session history\u2026",
    "search.hasMore": "Showing the first {n} results. Narrow your search.",
    "empty.none": "No sessions yet",
    "empty.noneArchived": "No archived sessions yet",
    "empty.viewOthers": "View other sessions",
    "dialog.cancel": "Cancel",
    "dialog.save": "Save",
    "dialog.delete": "Delete",
    "dialog.renameWorkspaceTitle": "Rename workspace",
    "dialog.renameSessionTitle": "Rename session",
    "dialog.renameWorkspaceInput": "Workspace name",
    "dialog.renameSessionInput": "Session name",
    "dialog.deleteWorkspaceTitle": "Delete workspace \u201C{name}\u201D?",
    "dialog.deleteWorkspaceBody": "Only the workspace registration is removed. Its sessions stay available under Ungrouped; directories and session logs are not deleted.",
    "dialog.stopAndArchiveTitle": "Archive running session?",
    "dialog.stopAndArchiveBody": "This session is still running work. Stop that work and archive it?",
    "dialog.stopAndArchiveConfirm": "Stop and archive",
    "dialog.working": "Working\u2026",
    "dialog.activity": "Running work",
    "toast.archived": "Session archived",
    "toast.undo": "Undo",
    "toast.showArchived": "Filter archived sessions",
    "sessions.expand": "Show {n} more sessions",
    "sessions.collapse": "Show less",
    "archive.turn": "Turn in progress",
    "archive.subagents": "{n} subagents: {names}",
    "archive.jobs": "{n} background jobs: {names}",
    "archive.schedules": "{n} scheduled reminders: {names}",
    "archive.other": "{n} other activities ({kind})",
    "notice.copySuccess": "Session ID copied",
    "notice.copyFailed": "Could not copy the session ID",
    "notice.archiveFailed": "Could not archive the session",
    "notice.unarchiveFailed": "Could not restore the session",
    "notice.pinFailed": "Could not pin the session",
    "notice.unpinFailed": "Could not unpin the session",
    "notice.renameFailed": "Could not rename the workspace",
    "notice.deleteFailed": "Could not delete the workspace",
    "notice.addFailed": "Could not add the workspace",
    "notice.renameSessionFailed": "Could not rename the session",
    "notice.forkFailed": "Could not fork the session",
    "notice.forkRequiresOpen": "Open this session before forking it.",
    "notice.archiveAllDone": "Archived {n} sessions",
    "notice.archiveAllFailed": "Could not archive the workspace\u2019s sessions",
    "notice.openArchived": "Archived sessions cannot be opened. Unarchive it to view.",
    "notice.workspaceStillRunning": "The workspace\u2019s sessions are still running. Stop them first.",
    "notice.readingFailed": "Could not update the unread state",
    "time.now": "now",
    "time.min": "{n}m",
    "time.hour": "{n}h",
    "time.day": "{n}d",
    "status.running": "Running",
    "status.waitingApproval": "Waiting for approval",
    "status.planReview": "Plan awaiting review",
    "status.waitingAnswer": "Waiting for answer",
    "status.waiting": "Waiting for you",
    "status.failed": "Ended with an error",
    "status.done": "Completed",
    "action.more": "More actions",
    "action.newSession": "New session",
    "loading": "Loading workspaces\u2026"
  };
  var zh = {
    "section.workspaces": "\u5DE5\u4F5C\u533A",
    "section.sessions": "\u4F1A\u8BDD",
    "viewOptions.label": "\u89C6\u56FE\u9009\u9879",
    "groupBy.label": "\u5206\u7EC4\u65B9\u5F0F",
    "groupBy.workspace": "\u6309\u5DE5\u4F5C\u533A",
    "groupBy.workspaceTree": "\u6309\u5DE5\u4F5C\u533A\u6811",
    "groupBy.workspaceTreeExtended": "\u6309\u5DE5\u4F5C\u533A\u6811\uFF08\u6269\u5C55\uFF09",
    "groupBy.flat": "\u5355\u5217\u8868",
    "orderBy.label": "\u6392\u5E8F\u65B9\u5F0F",
    "orderBy.manual": "\u624B\u52A8\u6392\u5E8F",
    "orderBy.updated": "\u6700\u8FD1\u66F4\u65B0",
    "filterBy.label": "\u7B5B\u9009\u4F1A\u8BDD",
    "filter.hideArchived": "\u9690\u85CF\u5DF2\u5F52\u6863",
    "filter.showArchived": "\u5168\u90E8\u5BF9\u8BDD\uFF08\u663E\u793A\u5DF2\u5F52\u6863\uFF09",
    "filter.onlyArchived": "\u4EC5\u663E\u793A\u5DF2\u5F52\u6863",
    "group.ungrouped": "\u672A\u5206\u7EC4",
    "group.root": "\u5168\u90E8\u5DE5\u4F5C\u533A",
    "group.rootHint": "\u6309\u76EE\u5F55\u6C47\u603B\u6240\u6709\u5DF2\u6CE8\u518C\u5DE5\u4F5C\u533A\u53CA\u5176\u4F1A\u8BDD",
    "session.new": "\u65B0\u4F1A\u8BDD",
    "session.untitled": "\u672A\u547D\u540D",
    "workspace.add": "\u6DFB\u52A0\u5DE5\u4F5C\u533A",
    "workspace.defaultName": "\u9ED8\u8BA4\u5DE5\u4F5C\u533A",
    "workspace.menu": "{name} \u7684\u5DE5\u4F5C\u533A\u64CD\u4F5C",
    "workspace.rename": "\u91CD\u547D\u540D",
    "workspace.delete": "\u5220\u9664\u5DE5\u4F5C\u533A",
    "workspace.archiveAll": "\u5F52\u6863\u6240\u6709\u4F1A\u8BDD",
    "workspace.newSession": "\u5728 {name} \u4E2D\u65B0\u4F1A\u8BDD",
    "session.menu": "{name} \u7684\u4F1A\u8BDD\u64CD\u4F5C",
    "session.rename": "\u91CD\u547D\u540D",
    "session.fork": "\u5206\u53C9",
    "session.copyId": "\u590D\u5236 Session ID",
    "session.pin": "\u7F6E\u9876",
    "session.unpin": "\u53D6\u6D88\u7F6E\u9876",
    "session.archive": "\u5F52\u6863\u4F1A\u8BDD",
    "session.unarchive": "\u53D6\u6D88\u5F52\u6863",
    "session.markRead": "\u6807\u4E3A\u5DF2\u8BFB",
    "session.markUnread": "\u6807\u4E3A\u672A\u8BFB",
    "session.openArchived": "\u5DF2\u5F52\u6863\u5BF9\u8BDD\u6682\u65F6\u65E0\u6CD5\u67E5\u770B\uFF0C\u8BF7\u53D6\u6D88\u5F52\u6863\u540E\u67E5\u770B",
    "search.aria": "\u641C\u7D22\u4F1A\u8BDD",
    "search.placeholder": "\u641C\u7D22\u4F1A\u8BDD\u540D\u79F0",
    "search.clear": "\u6E05\u9664\u641C\u7D22",
    "search.close": "\u5173\u95ED\u641C\u7D22",
    "search.noMatches": "\u65E0\u5339\u914D\u4F1A\u8BDD",
    "search.results": "\u641C\u7D22\u7ED3\u679C",
    "search.pending": "\u6B63\u5728\u641C\u7D22\u4F1A\u8BDD\u5386\u53F2\u2026",
    "search.hasMore": "\u4EC5\u663E\u793A\u524D {n} \u6761\u7ED3\u679C\uFF0C\u8BF7\u7F29\u5C0F\u641C\u7D22\u8303\u56F4\u3002",
    "empty.none": "\u6682\u65E0\u4F1A\u8BDD",
    "empty.noneArchived": "\u6682\u65E0\u5DF2\u5F52\u6863\u4F1A\u8BDD",
    "empty.viewOthers": "\u67E5\u770B\u5176\u4ED6\u4F1A\u8BDD",
    "dialog.cancel": "\u53D6\u6D88",
    "dialog.save": "\u4FDD\u5B58",
    "dialog.delete": "\u5220\u9664",
    "dialog.renameWorkspaceTitle": "\u91CD\u547D\u540D\u5DE5\u4F5C\u533A",
    "dialog.renameSessionTitle": "\u91CD\u547D\u540D\u4F1A\u8BDD",
    "dialog.renameWorkspaceInput": "\u5DE5\u4F5C\u533A\u540D\u79F0",
    "dialog.renameSessionInput": "\u4F1A\u8BDD\u540D\u79F0",
    "dialog.deleteWorkspaceTitle": "\u5220\u9664\u5DE5\u4F5C\u533A\u201C{name}\u201D\uFF1F",
    "dialog.deleteWorkspaceBody": "\u53EA\u4F1A\u79FB\u9664\u5DE5\u4F5C\u533A\u767B\u8BB0\u3002\u5176\u4E2D\u7684\u4F1A\u8BDD\u4ECD\u53EF\u5728\u201C\u672A\u5206\u7EC4\u201D\u4E2D\u627E\u5230\uFF0C\u76EE\u5F55\u548C\u4F1A\u8BDD\u65E5\u5FD7\u4E0D\u4F1A\u88AB\u5220\u9664\u3002",
    "dialog.stopAndArchiveTitle": "\u5F52\u6863\u4ECD\u5728\u8FD0\u884C\u7684\u4F1A\u8BDD\uFF1F",
    "dialog.stopAndArchiveBody": "\u6B64\u4F1A\u8BDD\u4ECD\u6709\u6B63\u5728\u8FD0\u884C\u7684\u5DE5\u4F5C\u3002\u8981\u5148\u505C\u6B62\u8FD9\u4E9B\u5DE5\u4F5C\u5E76\u5F52\u6863\u5417\uFF1F",
    "dialog.stopAndArchiveConfirm": "\u505C\u6B62\u5E76\u5F52\u6863",
    "dialog.working": "\u5904\u7406\u4E2D\u2026",
    "dialog.activity": "\u6B63\u5728\u8FD0\u884C\u7684\u5DE5\u4F5C",
    "toast.archived": "\u4F1A\u8BDD\u5DF2\u5F52\u6863",
    "toast.undo": "\u64A4\u9500",
    "toast.showArchived": "\u7B5B\u9009\u5DF2\u5F52\u6863\u4F1A\u8BDD",
    "sessions.expand": "\u5C55\u5F00\u5176\u4F59 {n} \u4E2A\u4F1A\u8BDD",
    "sessions.collapse": "\u6536\u8D77",
    "archive.turn": "\u8FDB\u884C\u4E2D\u7684\u56DE\u5408",
    "archive.subagents": "{n} \u4E2A\u5B50\u667A\u80FD\u4F53\uFF1A{names}",
    "archive.jobs": "{n} \u4E2A\u540E\u53F0\u4EFB\u52A1\uFF1A{names}",
    "archive.schedules": "{n} \u4E2A\u5B9A\u65F6\u63D0\u9192\uFF1A{names}",
    "archive.other": "{n} \u4E2A\u5176\u4ED6\u6D3B\u52A8\uFF08{kind}\uFF09",
    "notice.copySuccess": "\u5DF2\u590D\u5236\u4F1A\u8BDD ID",
    "notice.copyFailed": "\u65E0\u6CD5\u590D\u5236\u4F1A\u8BDD ID",
    "notice.archiveFailed": "\u65E0\u6CD5\u5F52\u6863\u4F1A\u8BDD",
    "notice.unarchiveFailed": "\u65E0\u6CD5\u8FD8\u539F\u4F1A\u8BDD",
    "notice.pinFailed": "\u65E0\u6CD5\u7F6E\u9876\u4F1A\u8BDD",
    "notice.unpinFailed": "\u65E0\u6CD5\u53D6\u6D88\u7F6E\u9876\u4F1A\u8BDD",
    "notice.renameFailed": "\u65E0\u6CD5\u91CD\u547D\u540D\u5DE5\u4F5C\u533A",
    "notice.deleteFailed": "\u65E0\u6CD5\u5220\u9664\u5DE5\u4F5C\u533A",
    "notice.addFailed": "\u65E0\u6CD5\u6DFB\u52A0\u5DE5\u4F5C\u533A",
    "notice.renameSessionFailed": "\u65E0\u6CD5\u91CD\u547D\u540D\u4F1A\u8BDD",
    "notice.forkFailed": "\u65E0\u6CD5\u5206\u53C9\u4F1A\u8BDD",
    "notice.forkRequiresOpen": "\u8BF7\u5148\u6253\u5F00\u8BE5\u4F1A\u8BDD\u518D\u5206\u53C9\u3002",
    "notice.archiveAllDone": "\u5DF2\u5F52\u6863 {n} \u4E2A\u4F1A\u8BDD",
    "notice.archiveAllFailed": "\u65E0\u6CD5\u5F52\u6863\u8BE5\u5DE5\u4F5C\u533A\u7684\u4F1A\u8BDD",
    "notice.openArchived": "\u5DF2\u5F52\u6863\u5BF9\u8BDD\u6682\u65F6\u65E0\u6CD5\u67E5\u770B\uFF0C\u8BF7\u53D6\u6D88\u5F52\u6863\u540E\u67E5\u770B",
    "notice.workspaceStillRunning": "\u8BE5\u5DE5\u4F5C\u533A\u4ECD\u6709\u4F1A\u8BDD\u5728\u8FD0\u884C\uFF0C\u8BF7\u5148\u505C\u6B62\u5B83\u4EEC\u3002",
    "notice.readingFailed": "\u65E0\u6CD5\u66F4\u65B0\u4F1A\u8BDD\u7684\u672A\u8BFB\u72B6\u6001",
    "time.now": "\u521A\u521A",
    "time.min": "{n}\u5206\u949F",
    "time.hour": "{n}\u5C0F\u65F6",
    "time.day": "{n}\u5929",
    "status.running": "\u8FDB\u884C\u4E2D",
    "status.waitingApproval": "\u7B49\u5F85\u5BA1\u6279",
    "status.planReview": "\u8BA1\u5212\u5F85\u5BA1",
    "status.waitingAnswer": "\u7B49\u5F85\u56DE\u7B54",
    "status.waiting": "\u7B49\u5F85\u4F60\u5904\u7406",
    "status.failed": "\u8FD0\u884C\u51FA\u9519",
    "status.done": "\u5DF2\u5B8C\u6210",
    "action.more": "\u66F4\u591A\u64CD\u4F5C",
    "action.newSession": "\u65B0\u4F1A\u8BDD",
    "loading": "\u6B63\u5728\u52A0\u8F7D\u5DE5\u4F5C\u533A\u2026"
  };

  // src/client/plugin.jsx
  function sessionDropOrder(order, rows, drag, over) {
    const source = rows.find((row) => row.id === drag.sessionId);
    const target = rows.find((row) => row.id === over.id);
    if (source === void 0 || target === void 0 || source.blank || source.pinned !== drag.pinned || target.pinned !== drag.pinned || source.id === target.id || !order.includes(source.id) || !order.includes(target.id)) return void 0;
    const section = rows.filter((row) => row.pinned === drag.pinned);
    const sourceIndex = section.findIndex((row) => row.id === source.id);
    const withoutSource = section.filter((row) => row.id !== source.id);
    const insertAt = withoutSource.findIndex((row) => row.id === target.id) + (over.half === "after" ? 1 : 0);
    if (insertAt === sourceIndex) return void 0;
    const next = order.filter((id) => id !== source.id);
    const targetIndex = next.indexOf(target.id);
    if (targetIndex === -1) return void 0;
    next.splice(targetIndex + (over.half === "after" ? 1 : 0), 0, source.id);
    const blank = rows.find((row) => row.blank)?.id;
    return blank === void 0 ? next : [blank, ...next.filter((id) => id !== blank)];
  }
  function createPlugin(React, ReactDOM) {
    const { useState, useEffect, useMemo, useRef, useCallback } = React;
    const NS = "workspaceTreeExtended";
    const STORAGE_KEY = "dsh.workspaceTreeExtended.view.v2";
    const SEARCH_DEBOUNCE_MS = 250;
    const QUERY_MAX_LENGTH = 500;
    const cx = (...parts) => parts.filter(Boolean).join(" ");
    const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
    function defaultViewState() {
      return {
        groupBy: "workspace-tree",
        orderBy: "updated",
        archivedFilter: "default",
        groupExpansion: {},
        sessionOrderByAccount: {}
      };
    }
    function normalizeBooleanRecord(value) {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
      return Object.fromEntries(Object.entries(value).filter(([, entry]) => typeof entry === "boolean"));
    }
    function normalizeOrderRecord(value) {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
      const result = {};
      for (const [key, list] of Object.entries(value)) {
        if (!Array.isArray(list)) continue;
        result[key] = list.filter((id) => typeof id === "string");
      }
      return result;
    }
    function loadViewState() {
      try {
        if (typeof localStorage === "undefined") return defaultViewState();
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw === null) return defaultViewState();
        const data = JSON.parse(raw);
        if (data === null || typeof data !== "object" || Array.isArray(data)) return defaultViewState();
        return {
          groupBy: normalizeGroupBy(data.groupBy),
          orderBy: normalizeOrderBy(data.orderBy),
          archivedFilter: normalizeArchivedFilter(data.archivedFilter),
          groupExpansion: normalizeBooleanRecord(data.groupExpansion),
          sessionOrderByAccount: normalizeOrderRecord(data.sessionOrderByAccount)
        };
      } catch {
        return defaultViewState();
      }
    }
    function saveViewState(view) {
      try {
        if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(view));
      } catch {
      }
    }
    function createApi(ctx) {
      return {
        openSession(sessionId) {
          try {
            ctx.uiWorkspace.openSession(sessionId);
          } catch (error) {
            console.warn("workspace-tree-extended: open session failed", error);
          }
        },
        startSession(workspaceId) {
          try {
            ctx.uiWorkspace.startSession(workspaceId);
          } catch (error) {
            console.warn("workspace-tree-extended: start session failed", error);
          }
        },
        pickDirectory() {
          return ctx.uiWorkspace.pickDirectory();
        },
        createWorkspace(path) {
          return ctx.workspaces.create({ path });
        },
        renameWorkspace(workspaceId, title) {
          return ctx.workspaces.rename(workspaceId, title);
        },
        deleteWorkspace(workspaceId) {
          return ctx.workspaces.delete(workspaceId);
        },
        insertWorkspaceBefore(workspaceId, beforeWorkspaceId) {
          return ctx.workspaces.insertBefore(workspaceId, beforeWorkspaceId);
        },
        archiveSession(sessionId, options) {
          return ctx.uiWorkspace.archiveSession(sessionId, options);
        },
        unarchiveSession(sessionId) {
          return ctx.uiWorkspace.unarchiveSession(sessionId);
        },
        pinSession(sessionId) {
          return ctx.uiWorkspace.pinSession(sessionId);
        },
        unpinSession(sessionId) {
          return ctx.uiWorkspace.unpinSession(sessionId);
        },
        archiveAllSessions(workspaceId) {
          return ctx.uiWorkspace.archiveAllSessions(workspaceId);
        },
        forkSession(sessionId, onCreated) {
          return ctx.uiWorkspace.forkSession(sessionId, onCreated, { allowMigration: false });
        },
        async renameSession(sessionId, title) {
          const result = await ctx.sessions.using(
            sessionId,
            { source: "workspaceOperation" },
            (reference) => reference.binding.session.rename(title)
          );
          if (!result?.ok) throw new Error(result?.error?.message ?? "session rename failed");
          return result;
        },
        async searchSessions(query, signal) {
          const result = await ctx.sessions.search(query, signal);
          if (!result?.ok) throw new Error(result?.error?.message ?? "session search failed");
          return result.value ?? result;
        },
        async copyText(text) {
          try {
            await navigator.clipboard.writeText(text);
            return true;
          } catch {
            return false;
          }
        },
        markSession(sessionId, unread) {
          return ctx.uiSession.sessionStatus.mark(sessionId, unread);
        }
      };
    }
    function createUi(api) {
      const portal = (node) => ReactDOM !== null && typeof ReactDOM.createPortal === "function" && typeof document !== "undefined" ? ReactDOM.createPortal(node, document.body) : node;
      const rowHalf = (event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
      };
      function useNativeDragAcceptance(active) {
        useEffect(() => {
          if (!active) return void 0;
          const accept = (event) => {
            event.preventDefault();
          };
          document.addEventListener("dragover", accept);
          document.addEventListener("drop", accept);
          return () => {
            document.removeEventListener("dragover", accept);
            document.removeEventListener("drop", accept);
          };
        }, [active]);
      }
      function Icon({ size = 16, className, children }) {
        return /* @__PURE__ */ React.createElement(
          "svg",
          {
            width: size,
            height: size,
            viewBox: "0 0 16 16",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "1.5",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            "aria-hidden": "true",
            className
          },
          children
        );
      }
      const IconFolderClosed = ({ size = 16, className }) => /* @__PURE__ */ React.createElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", className }, /* @__PURE__ */ React.createElement("path", { vectorEffect: "non-scaling-stroke", d: "M1.50439 3.11059C1.50439 2.55831 1.95211 2.1106 2.50439 2.1106H5.43389C5.67773 2.1106 5.91318 2.19969 6.09593 2.36113L7.71649 3.79265C7.89924 3.95409 8.1347 4.04319 8.3785 4.04319H13.4958C14.0481 4.04319 14.4958 4.4909 14.4958 5.04319V12.8894C14.4958 13.4417 14.0481 13.8894 13.4958 13.8894H2.50439C1.95211 13.8894 1.50439 13.4417 1.50439 12.8894V4.04319V3.11059Z", stroke: "currentColor" }), /* @__PURE__ */ React.createElement("path", { vectorEffect: "non-scaling-stroke", d: "M3.63501 7.66614H12.3647", stroke: "currentColor" }));
      const IconFolderOpen = ({ size = 16, className }) => /* @__PURE__ */ React.createElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", className }, /* @__PURE__ */ React.createElement("path", { d: "M2.55912 7.93683C2.67584 7.49906 3.0723 7.19446 3.52536 7.19446H13.6491C14.3061 7.19446 14.7846 7.81725 14.6153 8.45209L13.4411 12.856C13.3244 13.2938 12.9279 13.5984 12.4748 13.5984H2.35113C1.69411 13.5984 1.21562 12.9756 1.38489 12.3407L2.55912 7.93683Z", fill: "currentColor", opacity: "0.16" }), /* @__PURE__ */ React.createElement("path", { d: "M13.6491 6.69446C14.6346 6.69453 15.3522 7.62895 15.0983 8.58118L13.9245 12.9845C13.7494 13.6412 13.1539 14.0988 12.4743 14.0988H2.35126C1.36574 14.0988 0.648153 13.1643 0.902044 12.212L2.07587 7.80774C2.25102 7.15128 2.84567 6.69455 3.52509 6.69446H13.6491ZM3.52509 7.69446C3.29865 7.69455 3.10004 7.84674 3.04169 8.06555L1.86786 12.4698C1.78345 12.7872 2.02285 13.0988 2.35126 13.0988H12.4743C12.7007 13.0988 12.8992 12.9463 12.9577 12.7277L14.1325 8.32336C14.2171 8.00598 13.9776 7.69453 13.6491 7.69446H3.52509Z", fill: "currentColor" }), /* @__PURE__ */ React.createElement("path", { d: "M4.7666 1.90137C5.13227 1.90144 5.48571 2.03525 5.75977 2.27734L7.27246 3.61328C7.36379 3.69382 7.48174 3.73828 7.60352 3.73828H12.3994C13.2276 3.73841 13.8993 4.41005 13.8994 5.23828V6.7168C13.8183 6.70327 13.735 6.69436 13.6494 6.69434H12.8994V5.23828C12.8993 4.96233 12.6754 4.73841 12.3994 4.73828H7.60352C7.23781 4.73828 6.88446 4.60438 6.61035 4.3623L5.09766 3.02637C5.00636 2.94576 4.88838 2.90144 4.7666 2.90137H2.0498C1.77366 2.90137 1.5498 3.12523 1.5498 3.40137V9.78223L0.902344 12.2119C0.648452 13.1642 1.36604 14.0986 2.35156 14.0986H2.0498C1.2214 14.0986 0.549838 13.427 0.549805 12.5986V3.40137C0.549805 2.57294 1.22138 1.90137 2.0498 1.90137H4.7666Z", fill: "currentColor" }));
      const IconChevron = ({ size = 14 }) => /* @__PURE__ */ React.createElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement("path", { d: "M5.5 4.5C5.5 4.40714 5.52586 4.31612 5.57467 4.23713C5.62349 4.15815 5.69334 4.09431 5.77639 4.05279C5.85945 4.01126 5.95242 3.99368 6.0449 4.00202C6.13738 4.01036 6.22572 4.04429 6.3 4.1L10.967 7.6C11.0291 7.64657 11.0795 7.70697 11.1142 7.77639C11.1489 7.84582 11.167 7.92238 11.167 8C11.167 8.07762 11.1489 8.15418 11.1142 8.22361C11.0795 8.29303 11.0291 8.35343 10.967 8.4L6.3 11.9C6.22572 11.9557 6.13738 11.9896 6.0449 11.998C5.95242 12.0063 5.85945 11.9887 5.77639 11.9472C5.69334 11.9057 5.62349 11.8419 5.57467 11.7629C5.52586 11.6839 5.5 11.5929 5.5 11.5V4.5Z", fill: "currentColor" }));
      const IconSearch = ({ size = 16 }) => /* @__PURE__ */ React.createElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", strokeWidth: "1", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement("path", { vectorEffect: "non-scaling-stroke", d: "M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z", stroke: "currentColor" }), /* @__PURE__ */ React.createElement("path", { vectorEffect: "non-scaling-stroke", d: "M10.2991 10.3933L14.7783 14.8725", stroke: "currentColor" }));
      const IconSliders = ({ size = 16 }) => /* @__PURE__ */ React.createElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", strokeWidth: "1", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement("path", { vectorEffect: "non-scaling-stroke", d: "M1.5 5H8.5M11.5 5H14.5M1.5 11H4.5M7.5 11H14.5", stroke: "currentColor" }), /* @__PURE__ */ React.createElement("circle", { vectorEffect: "non-scaling-stroke", cx: "10", cy: "5", r: "1.5", stroke: "currentColor" }), /* @__PURE__ */ React.createElement("circle", { vectorEffect: "non-scaling-stroke", cx: "6", cy: "11", r: "1.5", stroke: "currentColor" }));
      const IconPlus = ({ size = 16 }) => /* @__PURE__ */ React.createElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", strokeWidth: "1", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement("path", { d: "M5.54492 2.06738C5.91034 2.06754 6.26318 2.20149 6.53711 2.44336L7.94043 3.68164V4.7998C7.71462 4.74105 7.50367 4.63139 7.32617 4.47461L5.87598 3.19238C5.78477 3.11185 5.66658 3.06754 5.54492 3.06738H2.94922C2.67322 3.06738 2.44946 3.29145 2.44922 3.56738V12.4326C2.44927 12.7087 2.67311 12.9326 2.94922 12.9326H12.9326C13.2086 12.9325 13.4326 12.7086 13.4326 12.4326V8.53613H14.4326V12.4326C14.4326 13.2609 13.7609 13.9325 12.9326 13.9326H2.94922C2.12083 13.9326 1.44927 13.261 1.44922 12.4326V3.56738C1.44946 2.73916 2.12094 2.06738 2.94922 2.06738H5.54492Z", fill: "currentColor" }), /* @__PURE__ */ React.createElement("path", { vectorEffect: "non-scaling-stroke", d: "M9.75977 4.50208H14.5509", stroke: "currentColor" }), /* @__PURE__ */ React.createElement("path", { vectorEffect: "non-scaling-stroke", d: "M12.1492 6.89758L12.1492 2.10642", stroke: "currentColor" }));
      const IconMore = ({ size = 16 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("circle", { cx: "3.5", cy: "8", r: "1", fill: "currentColor", stroke: "none" }), /* @__PURE__ */ React.createElement("circle", { cx: "8", cy: "8", r: "1", fill: "currentColor", stroke: "none" }), /* @__PURE__ */ React.createElement("circle", { cx: "12.5", cy: "8", r: "1", fill: "currentColor", stroke: "none" }));
      const IconNewChat = ({ size = 14 }) => /* @__PURE__ */ React.createElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", strokeWidth: "1", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement("path", { vectorEffect: "non-scaling-stroke", d: "M2.37091 11.2501C1.58745 9.89288 1.32067 8.29835 1.61969 6.76006C1.91872 5.22177 2.76342 3.8433 3.99826 2.87846C5.2331 1.91362 6.77494 1.42737 8.33988 1.50925C9.90482 1.59113 11.3875 2.23562 12.5149 3.32406C13.6425 4.41269 14.3387 5.87206 14.4754 7.4334C14.612 8.99474 14.18 10.5529 13.2587 11.8209C12.3375 13.0888 10.9891 13.9813 9.46194 14.3337C8.18691 14.628 6.85895 14.5294 5.64989 14.0605C5.1712 13.8748 4.76962 13.4932 4.26534 13.3967C3.67413 13.2835 2.95257 13.5598 2.03794 14.3337", stroke: "currentColor" }), /* @__PURE__ */ React.createElement("path", { vectorEffect: "non-scaling-stroke", d: "M8 5V11", stroke: "currentColor" }), /* @__PURE__ */ React.createElement("path", { vectorEffect: "non-scaling-stroke", d: "M5 8H11", stroke: "currentColor" }));
      const IconClose = ({ size = 14 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("path", { d: "m4 4 8 8M12 4l-8 8" }));
      const IconCheck = ({ size = 14 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("path", { d: "m3 8.5 3.2 3.2L13 4.7" }));
      const IconPin = ({ size = 12 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("path", { d: "M9.4 2.6 13.4 6.6l-1.5.4-1.1 2.8-1.7 1.7-1.2-1.2-2.5 2.5-.9-.9 2.5-2.5-1.2-1.2L7.9 6.5l2.8-1.1.4-1.5Z" }));
      const IconArchive = ({ size = 14 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("path", { d: "M2.5 5.5h11v7.2h-11zM2 3h12v2.5H2z" }), /* @__PURE__ */ React.createElement("path", { d: "M5.2 8.8h5.6" }));
      const IconUnarchive = ({ size = 14 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("path", { d: "M2.5 5.5h11v7.2H2.5zM2 3h12v2.5H2z" }), /* @__PURE__ */ React.createElement("path", { d: "M8 11V7.4M6.2 9.1 8 7.3l1.8 1.8" }));
      const IconEdit = ({ size = 14 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("path", { d: "M3 13l.7-3.1L11.4 2.2l2.4 2.4L6.1 12.3 3 13Z" }), /* @__PURE__ */ React.createElement("path", { d: "M9.9 3.7 12.3 6.1" }));
      const IconTrash = ({ size = 14 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("path", { d: "M2.8 4.5h10.4M5.5 4.5V2.8h5v1.7M4.2 4.5l.7 8.7h6.2l.7-8.7M6.7 7v4M9.3 7v4" }));
      const IconFork = ({ size = 14 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("circle", { cx: "4", cy: "3.2", r: "1.4" }), /* @__PURE__ */ React.createElement("circle", { cx: "11.5", cy: "6.2", r: "1.4" }), /* @__PURE__ */ React.createElement("circle", { cx: "4", cy: "12.8", r: "1.4" }), /* @__PURE__ */ React.createElement("path", { d: "M4 4.6v6.8M5.4 7.8h2.6a2 2 0 0 0 2-2V6.2" }));
      const IconCopy = ({ size = 14 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("rect", { x: "2.8", y: "5", width: "7.7", height: "8", rx: "1.3" }), /* @__PURE__ */ React.createElement("path", { d: "M5.5 4.2V3.2A1.2 1.2 0 0 1 6.7 2h5.1A1.2 1.2 0 0 1 13 3.2v6.3a1.2 1.2 0 0 1-1.2 1.2h-.9" }));
      const IconMarkRead = ({ size = 14 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("rect", { x: "2.3", y: "3.5", width: "11.4", height: "9", rx: "1.5" }), /* @__PURE__ */ React.createElement("path", { d: "m3.4 5.3 4.6 3.4 4.6-3.4" }));
      const IconMarkUnread = ({ size = 14 }) => /* @__PURE__ */ React.createElement(Icon, { size }, /* @__PURE__ */ React.createElement("rect", { x: "2.3", y: "3.5", width: "11.4", height: "9", rx: "1.5" }), /* @__PURE__ */ React.createElement("path", { d: "m3.4 5.3 4.6 3.4 4.6-3.4" }), /* @__PURE__ */ React.createElement("circle", { cx: "12.5", cy: "3.5", r: "1.8", fill: "currentColor", stroke: "none" }));
      function relativeTimeLabel(updatedAt, now, t) {
        const diff = Math.max(0, now - updatedAt);
        const minutes = Math.floor(diff / 6e4);
        if (minutes < 1) return t("time.now");
        if (minutes < 60) return t("time.min", { n: minutes });
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return t("time.hour", { n: hours });
        return t("time.day", { n: Math.floor(hours / 24) });
      }
      function OngoingLoader({ size = 14 }) {
        const style = {
          width: `${size}px`,
          height: `${size}px`,
          "--wt-ext-spinner-stroke": `${size / 12}px`,
          "--wt-ext-spinner-inset": `${size / 16}px`
        };
        return /* @__PURE__ */ React.createElement("span", { className: "wt-ext-spinner", "data-state": "ongoing", style, "aria-hidden": "true" }, /* @__PURE__ */ React.createElement("span", { className: "wt-ext-spinner-track" }), /* @__PURE__ */ React.createElement("span", { className: "wt-ext-spinner-rotor" }, /* @__PURE__ */ React.createElement("span", { className: "wt-ext-spinner-clip", "data-side": "left" }, /* @__PURE__ */ React.createElement("span", { className: "wt-ext-spinner-arc" })), /* @__PURE__ */ React.createElement("span", { className: "wt-ext-spinner-clip", "data-side": "right" }, /* @__PURE__ */ React.createElement("span", { className: "wt-ext-spinner-arc" }))));
      }
      function sessionDotClass(node) {
        if (node.archived) return void 0;
        if (node.pendingInteraction !== void 0) return "wt-ext-dot-waiting";
        if (node.running || node.runningSubagentCount > 0) return "wt-ext-dot-running";
        if (node.failed) return "wt-ext-dot-failed";
        if (node.completed) return "wt-ext-dot-done";
        return void 0;
      }
      function statusLabel(node, t) {
        if (node.pendingInteraction === "approval") return t("status.waitingApproval");
        if (node.pendingInteraction === "plan-review") return t("status.planReview");
        if (node.pendingInteraction === "question") return t("status.waitingAnswer");
        if (node.pendingInteraction !== void 0) return t("status.waiting");
        if (node.running || node.runningSubagentCount > 0) return t("status.running");
        if (node.failed) return t("status.failed");
        if (node.completed) return t("status.done");
        return void 0;
      }
      function Menu({ menu, onClose }) {
        const ref = useRef(null);
        useEffect(() => {
          const onKey = (event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              onClose();
              return;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
              const buttons = ref.current === null ? [] : Array.from(ref.current.querySelectorAll("button:not(:disabled)"));
              if (buttons.length === 0) return;
              event.preventDefault();
              const current = buttons.indexOf(document.activeElement);
              let next = 0;
              if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % buttons.length;
              else if (event.key === "ArrowUp") next = current < 0 ? buttons.length - 1 : (current - 1 + buttons.length) % buttons.length;
              else if (event.key === "End") next = buttons.length - 1;
              buttons[next]?.focus({ preventScroll: true });
            }
          };
          const onDown = (event) => {
            if (ref.current !== null && !ref.current.contains(event.target)) onClose();
          };
          document.addEventListener("keydown", onKey);
          document.addEventListener("mousedown", onDown, true);
          return () => {
            document.removeEventListener("keydown", onKey);
            document.removeEventListener("mousedown", onDown, true);
          };
        }, [onClose]);
        useEffect(() => {
          const opener = document.activeElement;
          const first = ref.current?.querySelector("button:not(:disabled)");
          first?.focus({ preventScroll: true });
          return () => {
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
          };
        }, [menu]);
        let style;
        if (menu.point !== void 0) {
          const estimatedHeight = Math.min(360, menu.items.reduce((sum, item) => sum + (item.type === "label" ? 24 : item.type === "separator" ? 9 : 32), 12));
          const estimatedWidth = 220;
          const left = Math.max(8, Math.min(menu.point.x, window.innerWidth - estimatedWidth - 8));
          const top = menu.point.y + estimatedHeight > window.innerHeight - 8 ? Math.max(8, menu.point.y - estimatedHeight) : menu.point.y;
          style = { left: `${left}px`, top: `${top}px` };
        } else {
          const { rect, up } = menu;
          style = {
            ...up ? { bottom: `${Math.max(8, window.innerHeight - rect.top + 4)}px` } : { top: `${rect.bottom + 4}px` },
            right: `${Math.max(8, window.innerWidth - rect.right)}px`
          };
        }
        const content = /* @__PURE__ */ React.createElement("div", { ref, className: "wt-ext-menu", role: "menu", "aria-label": menu.label, style }, menu.items.map((item, index) => {
          if (item.type === "label") {
            return /* @__PURE__ */ React.createElement("div", { key: item.key ?? `label-${index}`, className: "wt-ext-menu-label" }, item.label);
          }
          if (item.type === "separator") {
            return /* @__PURE__ */ React.createElement("div", { key: item.key ?? `separator-${index}`, className: "wt-ext-menu-separator", role: "separator" });
          }
          return /* @__PURE__ */ React.createElement(
            "button",
            {
              key: item.key ?? `item-${index}`,
              type: "button",
              role: item.selected === void 0 ? "menuitem" : "menuitemradio",
              "aria-checked": item.selected === void 0 ? void 0 : item.selected === true,
              className: cx("wt-ext-menu-item", item.danger && "wt-ext-danger"),
              disabled: item.disabled === true,
              onClick: () => {
                onClose();
                item.onSelect?.();
              }
            },
            /* @__PURE__ */ React.createElement("span", { className: "wt-ext-menu-check" }, item.selected === true ? /* @__PURE__ */ React.createElement(IconCheck, { size: 14 }) : null),
            /* @__PURE__ */ React.createElement("span", { className: "wt-ext-menu-item-label" }, item.label)
          );
        }));
        return portal(content);
      }
      function activityLine(entry, t) {
        const items = Array.isArray(entry?.items) ? entry.items : [];
        const names = items.map((item) => item?.label ?? item?.id ?? "").filter(Boolean).join(", ");
        const n = items.length;
        if (entry?.kind === "turn") return t("archive.turn");
        if (entry?.kind === "subagent") return t("archive.subagents", { n, names });
        if (entry?.kind === "job") return t("archive.jobs", { n, names });
        if (entry?.kind === "schedule") return t("archive.schedules", { n, names });
        return t("archive.other", { n, kind: String(entry?.kind ?? "") });
      }
      function Dialog({ dialog, onCancel, onConfirm, t }) {
        const [value, setValue] = useState(dialog.initial ?? "");
        const [busy, setBusy] = useState(false);
        const [error, setError] = useState(null);
        const inputRef = useRef(null);
        const confirmRef = useRef(null);
        useEffect(() => {
          if (inputRef.current !== null) inputRef.current.focus();
          else confirmRef.current?.focus();
        }, []);
        useEffect(() => {
          const onKey = (event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              if (!busy) onCancel();
            }
          };
          document.addEventListener("keydown", onKey);
          return () => {
            document.removeEventListener("keydown", onKey);
          };
        }, [busy, onCancel]);
        const hasInput = typeof dialog.label === "string";
        const empty = hasInput && value.trim() === "";
        const cancel = () => {
          if (!busy) onCancel();
        };
        const confirm = () => {
          if (busy || empty) return;
          setBusy(true);
          setError(null);
          Promise.resolve().then(() => onConfirm(hasInput ? value.trim() : void 0)).then(() => {
            setBusy(false);
          }).catch((reason) => {
            setBusy(false);
            setError(reason instanceof Error ? reason.message : String(reason));
          });
        };
        const content = /* @__PURE__ */ React.createElement(
          "div",
          {
            className: "wt-ext-dialog-overlay",
            onMouseDown: (event) => {
              if (event.target === event.currentTarget) cancel();
            }
          },
          /* @__PURE__ */ React.createElement("div", { className: "wt-ext-dialog", role: "dialog", "aria-modal": "true", "aria-label": dialog.title }, /* @__PURE__ */ React.createElement("h2", { className: "wt-ext-dialog-title" }, dialog.title), dialog.body !== void 0 && /* @__PURE__ */ React.createElement("p", { className: "wt-ext-dialog-body" }, dialog.body), Array.isArray(dialog.activity) && dialog.activity.length > 0 && /* @__PURE__ */ React.createElement("ul", { className: "wt-ext-activity", "aria-label": t("dialog.activity") }, dialog.activity.map((entry, index) => /* @__PURE__ */ React.createElement("li", { key: `${entry?.kind ?? "activity"}-${index}` }, activityLine(entry, t)))), hasInput && /* @__PURE__ */ React.createElement(
            "input",
            {
              ref: inputRef,
              className: "wt-ext-dialog-input",
              type: "text",
              "aria-label": dialog.label,
              placeholder: dialog.label,
              value,
              onChange: (event) => {
                setValue(event.target.value);
              },
              onKeyDown: (event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  confirm();
                }
              }
            }
          ), error !== null && /* @__PURE__ */ React.createElement("div", { className: "wt-ext-dialog-error", role: "alert" }, error), /* @__PURE__ */ React.createElement("div", { className: "wt-ext-dialog-actions" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "wt-ext-btn", disabled: busy, onClick: cancel }, t("dialog.cancel")), /* @__PURE__ */ React.createElement(
            "button",
            {
              ref: confirmRef,
              type: "button",
              className: cx("wt-ext-btn", dialog.danger ? "wt-ext-btn-danger" : "wt-ext-btn-primary"),
              disabled: empty || busy,
              onClick: confirm
            },
            busy ? t("dialog.working") : dialog.confirmLabel
          )))
        );
        return portal(content);
      }
      function Toast({ toast, t, onDismiss }) {
        const isError = toast.tone === "error";
        return portal(
          /* @__PURE__ */ React.createElement(
            "div",
            {
              className: cx("wt-ext-toast", isError && "wt-ext-toast-error"),
              role: isError ? "alert" : "status",
              "aria-live": isError ? "assertive" : "polite"
            },
            /* @__PURE__ */ React.createElement("span", null, t(toast.key, toast.params)),
            Array.isArray(toast.actions) && toast.actions.length > 0 && /* @__PURE__ */ React.createElement("span", { className: "wt-ext-toast-actions" }, toast.actions.map((action, index) => /* @__PURE__ */ React.createElement(
              "button",
              {
                key: `${action.label}-${index}`,
                type: "button",
                className: "wt-ext-toast-action",
                onClick: () => {
                  onDismiss();
                  action.onClick();
                }
              },
              action.label
            )))
          )
        );
      }
      function SessionRow({
        node,
        depth,
        t,
        actions,
        currentId,
        useSessionAccess,
        now,
        drag
      }) {
        const canPin = useSessionAccess(node.id, node.pinned ? "workspace/unpinSession" : "workspace/pinSession");
        const canRename = useSessionAccess(node.id, "session/rename");
        const canFork = useSessionAccess(node.id, "session/fork");
        const canArchive = useSessionAccess(node.id, node.archived ? "workspace/unarchiveSession" : "workspace/archiveSession");
        const canMarkRead = useSessionAccess(node.id, "sessionStatus/mark");
        const canReorder = useSessionAccess(node.id, "workspace/insertSessionBefore");
        const displayTitle = node.blank ? t("session.new") : node.title || t("session.untitled");
        const selected = currentId !== void 0 && node.id === currentId;
        const runningPrimary = !node.archived && node.pendingInteraction === void 0 && (node.running || node.runningSubagentCount > 0);
        const dotClass = runningPrimary ? void 0 : sessionDotClass(node);
        const items = [];
        if (!node.blank && canPin && !node.archived) {
          items.push({
            key: "pin",
            label: t(node.pinned ? "session.unpin" : "session.pin"),
            onSelect: () => {
              node.pinned ? actions.unpinSession(node) : actions.pinSession(node);
            }
          });
        }
        if (!node.blank && canRename) {
          items.push({ key: "rename", label: t("session.rename"), onSelect: () => {
            actions.renameSession(node);
          } });
        }
        if (!node.blank && canMarkRead && !node.archived) {
          items.push({
            key: "read-state",
            label: t(node.completed ? "session.markRead" : "session.markUnread"),
            onSelect: () => {
              actions.markSession(node, !node.completed);
            }
          });
        }
        if (!node.blank && canFork) {
          items.push({ key: "fork", label: t("session.fork"), onSelect: () => {
            actions.forkSession(node);
          } });
        }
        items.push({ key: "copy", label: t("session.copyId"), onSelect: () => {
          actions.copySessionId(node);
        } });
        if (!node.blank && canArchive) {
          items.push(
            { type: "separator", key: "sep-archive" },
            {
              key: "archive",
              label: t(node.archived ? "session.unarchive" : "session.archive"),
              onSelect: () => {
                node.archived ? actions.unarchiveSession(node) : actions.archiveSession(node);
              }
            }
          );
        }
        const canDrag = canReorder && !node.blank && !node.archived && drag !== void 0;
        const dragHandlers = canDrag ? {
          draggable: true,
          onDragStart: (event) => {
            event.stopPropagation();
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", node.id);
            try {
              event.dataTransfer.setData("application/x-dsh-session", node.id);
            } catch {
            }
            drag.start(event);
          },
          onDragEnd: () => {
            drag.end();
          },
          onDragOver: drag.active ? (event) => {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "move";
            drag.hover(rowHalf(event));
          } : void 0,
          onDrop: drag.active ? (event) => {
            event.preventDefault();
            event.stopPropagation();
            drag.drop(rowHalf(event));
          } : void 0
        } : {};
        const markerClass = drag?.marker === "before" ? "wt-ext-drop-before" : drag?.marker === "after" ? "wt-ext-drop-after" : void 0;
        return /* @__PURE__ */ React.createElement(
          "div",
          {
            className: cx(
              "wt-ext-row",
              "wt-ext-session-row",
              selected && "wt-ext-selected",
              node.archived && "wt-ext-archived",
              markerClass
            ),
            style: { "--wt-ext-indent": `${depth * 12}px` },
            role: "treeitem",
            tabIndex: 0,
            "aria-selected": selected,
            "aria-disabled": node.archived || void 0,
            "data-row-key": `session:${node.id}`,
            title: node.archived ? `${displayTitle}
${t("session.openArchived")}` : displayTitle,
            onClick: () => {
              actions.openSession(node);
            },
            onContextMenu: (event) => {
              event.preventDefault();
              event.stopPropagation();
              actions.openContextMenu(event, items, t("session.menu", { name: displayTitle }));
            },
            onKeyDown: (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                actions.openSession(node);
              }
            },
            ...dragHandlers
          },
          /* @__PURE__ */ React.createElement("span", { className: "wt-ext-folder-cell" }, runningPrimary ? /* @__PURE__ */ React.createElement("span", { className: "wt-ext-status", title: statusLabel(node, t) }, /* @__PURE__ */ React.createElement(OngoingLoader, null)) : dotClass !== void 0 ? /* @__PURE__ */ React.createElement("span", { className: cx("wt-ext-dot", dotClass), title: statusLabel(node, t) }) : null),
          /* @__PURE__ */ React.createElement("span", { className: "wt-ext-title" }, displayTitle),
          /* @__PURE__ */ React.createElement("span", { className: "wt-ext-row-meta" }, node.pinned && /* @__PURE__ */ React.createElement("span", { className: "wt-ext-pin", title: t("session.pin") }, /* @__PURE__ */ React.createElement(IconPin, { size: 12 })), !node.blank && /* @__PURE__ */ React.createElement("span", { className: "wt-ext-time" }, relativeTimeLabel(node.updatedAt, now, t))),
          /* @__PURE__ */ React.createElement("span", { className: "wt-ext-row-actions" }, !node.blank && !node.archived && canPin && /* @__PURE__ */ React.createElement(
            "button",
            {
              type: "button",
              className: "wt-ext-icon-btn wt-ext-icon-btn-small",
              "aria-label": t(node.pinned ? "session.unpin" : "session.pin"),
              title: t(node.pinned ? "session.unpin" : "session.pin"),
              onClick: (event) => {
                event.stopPropagation();
                node.pinned ? actions.unpinSession(node) : actions.pinSession(node);
              }
            },
            /* @__PURE__ */ React.createElement(IconPin, { size: 13 })
          ), !node.blank && canArchive && !node.archived && /* @__PURE__ */ React.createElement(
            "button",
            {
              type: "button",
              className: "wt-ext-icon-btn wt-ext-icon-btn-small",
              "aria-label": t("session.archive"),
              title: t("session.archive"),
              onClick: (event) => {
                event.stopPropagation();
                actions.archiveSession(node);
              }
            },
            /* @__PURE__ */ React.createElement(IconArchive, { size: 14 })
          ), node.archived && canArchive && /* @__PURE__ */ React.createElement(
            "button",
            {
              type: "button",
              className: "wt-ext-icon-btn wt-ext-icon-btn-small",
              "aria-label": t("session.unarchive"),
              title: t("session.unarchive"),
              onClick: (event) => {
                event.stopPropagation();
                actions.unarchiveSession(node);
              }
            },
            /* @__PURE__ */ React.createElement(IconUnarchive, { size: 14 })
          ), /* @__PURE__ */ React.createElement(
            "button",
            {
              type: "button",
              className: "wt-ext-icon-btn wt-ext-icon-btn-small",
              "aria-label": t("session.menu", { name: displayTitle }),
              "aria-haspopup": "menu",
              title: t("action.more"),
              onClick: (event) => {
                event.stopPropagation();
                actions.openMenu(event, items, t("session.menu", { name: displayTitle }));
              }
            },
            /* @__PURE__ */ React.createElement(IconMore, { size: 14 })
          ))
        );
      }
      function WorkspaceHeader({
        node,
        depth,
        t,
        actions,
        useWorkspaceAccess,
        wsDrag,
        markerClass
      }) {
        const canCreate = useWorkspaceAccess(node.workspaceId, "session/create");
        const canRename = useWorkspaceAccess(node.workspaceId, "workspace/rename");
        const canDelete = useWorkspaceAccess(node.workspaceId, "workspace/delete");
        const canArchiveAll = useWorkspaceAccess(node.workspaceId, "workspace/archiveAllSessions");
        const canReorder = useWorkspaceAccess(node.workspaceId, "workspace/insertBefore");
        const active = node.children.some((child) => child.containsCurrent) || node.expanded && node.containsCurrent;
        const items = [];
        if (canRename) items.push({ key: "rename", label: t("workspace.rename"), onSelect: () => {
          actions.renameWorkspace(node);
        } });
        if (canArchiveAll) items.push({ key: "archive-all", label: t("workspace.archiveAll"), onSelect: () => {
          actions.archiveAllSessions(node);
        } });
        if (canDelete) {
          items.push(
            { type: "separator", key: "sep-delete" },
            { key: "delete", label: t("workspace.delete"), danger: true, onSelect: () => {
              actions.deleteWorkspace(node);
            } }
          );
        }
        const canDrag = canReorder && wsDrag !== void 0;
        const dragHandlers = canDrag ? {
          draggable: true,
          onDragStart: (event) => {
            event.stopPropagation();
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", node.workspaceId);
            wsDrag.start(event);
          },
          onDragEnd: () => {
            wsDrag.end();
          },
          onDragOver: wsDrag.active ? (event) => {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "move";
            wsDrag.hover(rowHalf(event));
          } : void 0,
          onDrop: wsDrag.active ? (event) => {
            event.preventDefault();
            event.stopPropagation();
            wsDrag.drop(rowHalf(event));
          } : void 0
        } : {};
        return /* @__PURE__ */ React.createElement(
          "div",
          {
            className: cx(
              "wt-ext-row",
              "wt-ext-folder-row",
              markerClass
            ),
            style: { "--wt-ext-indent": `${depth * 12}px` },
            role: "treeitem",
            tabIndex: 0,
            "aria-expanded": node.expanded,
            "data-row-key": `workspace:${node.key}`,
            title: node.path ?? node.label,
            onClick: () => {
              actions.toggleGroup(node.key, node.expanded);
            },
            onContextMenu: (event) => {
              if (items.length === 0) return;
              event.preventDefault();
              event.stopPropagation();
              actions.openContextMenu(event, items, t("workspace.menu", { name: node.label }));
            },
            onKeyDown: (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                actions.toggleGroup(node.key, node.expanded);
              }
            },
            ...dragHandlers
          },
          /* @__PURE__ */ React.createElement("span", { className: cx("wt-ext-folder-cell", active && "wt-ext-folder-active") }, node.expanded ? /* @__PURE__ */ React.createElement(IconFolderOpen, { size: 16, className: "wt-ext-folder" }) : /* @__PURE__ */ React.createElement(IconFolderClosed, { size: 16, className: "wt-ext-folder" })),
          /* @__PURE__ */ React.createElement("span", { className: cx("wt-ext-chevron", node.expanded && "wt-ext-chevron-open") }, /* @__PURE__ */ React.createElement(IconChevron, null)),
          /* @__PURE__ */ React.createElement("span", { className: "wt-ext-title" }, node.label),
          /* @__PURE__ */ React.createElement("span", { className: "wt-ext-row-actions" }, canCreate && /* @__PURE__ */ React.createElement(
            "button",
            {
              type: "button",
              className: "wt-ext-icon-btn wt-ext-icon-btn-small",
              "aria-label": t("workspace.newSession", { name: node.label }),
              title: t("action.newSession"),
              onClick: (event) => {
                event.stopPropagation();
                actions.startSession(node.workspaceId);
              }
            },
            /* @__PURE__ */ React.createElement(IconNewChat, { size: 14 })
          ), items.length > 0 && /* @__PURE__ */ React.createElement(
            "button",
            {
              type: "button",
              className: "wt-ext-icon-btn wt-ext-icon-btn-small",
              "aria-label": t("workspace.menu", { name: node.label }),
              "aria-haspopup": "menu",
              title: t("action.more"),
              onClick: (event) => {
                event.stopPropagation();
                actions.openMenu(event, items, t("workspace.menu", { name: node.label }));
              }
            },
            /* @__PURE__ */ React.createElement(IconMore, { size: 14 })
          ))
        );
      }
      function FolderHeader({ node, depth, t, actions }) {
        const label = node.kind === "root" ? t("group.root") : node.kind === "ungrouped" ? t("group.ungrouped") : node.label;
        const title = node.kind === "root" ? t("group.rootHint") : node.path ?? label;
        const active = node.kind === "ungrouped" && node.expanded && node.containsCurrent;
        return /* @__PURE__ */ React.createElement(
          "div",
          {
            className: cx("wt-ext-row", "wt-ext-folder-row"),
            style: { "--wt-ext-indent": `${depth * 12}px` },
            role: "treeitem",
            tabIndex: 0,
            "aria-expanded": node.expanded,
            "data-row-key": `folder:${node.key}`,
            title,
            onClick: () => {
              actions.toggleGroup(node.key, node.expanded);
            },
            onKeyDown: (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                actions.toggleGroup(node.key, node.expanded);
              }
            }
          },
          /* @__PURE__ */ React.createElement("span", { className: cx("wt-ext-folder-cell", active && "wt-ext-folder-active") }, node.expanded ? /* @__PURE__ */ React.createElement(IconFolderOpen, { size: 16, className: "wt-ext-folder" }) : /* @__PURE__ */ React.createElement(IconFolderClosed, { size: 16, className: "wt-ext-folder" })),
          /* @__PURE__ */ React.createElement("span", { className: cx("wt-ext-chevron", node.expanded && "wt-ext-chevron-open") }, /* @__PURE__ */ React.createElement(IconChevron, null)),
          /* @__PURE__ */ React.createElement("span", { className: cx("wt-ext-title", (node.kind === "root" || node.kind === "folder") && "wt-ext-virtual-label") }, label)
        );
      }
      function EmptyState({ archivedOnly, t, actions }) {
        return /* @__PURE__ */ React.createElement("div", { className: "wt-ext-empty", "data-row-key": "empty" }, /* @__PURE__ */ React.createElement("span", null, t(archivedOnly ? "empty.noneArchived" : "empty.none")), archivedOnly && /* @__PURE__ */ React.createElement("button", { type: "button", className: "wt-ext-empty-action", onClick: actions.leaveArchivedOnly }, t("empty.viewOthers")));
      }
      function GroupedTree({
        derived,
        view,
        workspaces,
        t,
        actions,
        useSessionAccess,
        useWorkspaceAccess,
        currentId
      }) {
        const [sessionDrag, setSessionDrag] = useState(null);
        const sessionDragRef = useRef(null);
        const sessionDropCommitted = useRef(false);
        const [workspaceDrag, setWorkspaceDrag] = useState(null);
        const workspaceDragRef = useRef(null);
        const workspaceDropCommitted = useRef(false);
        const [watermarks, setWatermarks] = useState({});
        const mode = view.groupBy;
        const parents = useMemo(() => {
          if (mode === "workspace-tree") return workspaceParentMap(workspaces);
          return new Map(workspaces.map((workspace) => [workspace.workspaceId, void 0]));
        }, [mode, workspaces]);
        const allowWorkspaceDrag = mode !== "workspace-tree-extended";
        useNativeDragAcceptance(sessionDrag !== null || workspaceDrag !== null);
        const now = Date.now();
        useEffect(() => {
          setWatermarks({});
        }, [view.groupBy, view.orderBy, view.archivedFilter]);
        const setSessionDragState = (next) => {
          sessionDragRef.current = next;
          setSessionDrag(next);
        };
        const setWorkspaceDragState = (next) => {
          workspaceDragRef.current = next;
          setWorkspaceDrag(next);
        };
        const commitSessionDrag = (active, over) => {
          if (active === null || sessionDropCommitted.current) return;
          sessionDropCommitted.current = true;
          setSessionDragState(null);
          if (over.id === active.sessionId) return;
          const order = derived.accountOrders[active.accountKey] ?? [];
          const next = sessionDropOrder(order, active.rows, active, over);
          if (next !== void 0) actions.saveSessionOrder(active.accountKey, next);
        };
        const commitWorkspaceDrag = (active, over) => {
          if (active === null || workspaceDropCommitted.current) return;
          workspaceDropCommitted.current = true;
          setWorkspaceDragState(null);
          const owner = parents.get(active.workspaceId);
          const siblings = workspaces.filter((workspace) => parents.get(workspace.workspaceId) === owner);
          const rowIndex = siblings.findIndex((workspace) => workspace.workspaceId === over.id);
          if (rowIndex === -1) return;
          const anchor = over.half === "before" ? over.id : siblings[rowIndex + 1]?.workspaceId;
          if (anchor === active.workspaceId) return;
          const sourceIndex = siblings.findIndex((workspace) => workspace.workspaceId === active.workspaceId);
          const anchorIndex = anchor === void 0 ? siblings.length : siblings.findIndex((workspace) => workspace.workspaceId === anchor);
          if (sourceIndex !== -1 && (anchorIndex === sourceIndex || anchorIndex === sourceIndex + 1)) return;
          actions.reorderWorkspace(active.workspaceId, anchor);
        };
        const sessionDragProps = (accountKey, rows, node) => {
          const current = sessionDrag;
          const sameGroup = current !== null && current.accountKey === accountKey;
          const compatible = sameGroup && current.pinned === node.pinned;
          return {
            active: compatible,
            marker: sameGroup && current.over?.id === node.id ? current.over.half : null,
            start: () => {
              sessionDropCommitted.current = false;
              setSessionDragState({
                accountKey,
                sessionId: node.id,
                pinned: node.pinned,
                rows,
                over: null
              });
            },
            hover: (half) => {
              const active = sessionDragRef.current;
              if (active === null) return;
              setSessionDragState({ ...active, over: { id: node.id, half: node.blank ? "after" : half } });
            },
            drop: (half) => {
              const active = sessionDragRef.current;
              if (active === null) return;
              commitSessionDrag(active, { id: node.id, half: node.blank ? "after" : half });
            },
            end: () => {
              const active = sessionDragRef.current;
              if (active !== null && active.over !== null && !sessionDropCommitted.current) {
                commitSessionDrag(active, active.over);
              } else {
                setSessionDragState(null);
                sessionDropCommitted.current = false;
              }
            }
          };
        };
        const workspaceDragProps = (node) => {
          if (!allowWorkspaceDrag) return void 0;
          const current = workspaceDrag;
          const active = current !== null && parents.get(current.workspaceId) === parents.get(node.workspaceId);
          return {
            active,
            marker: active && current.over?.id === node.workspaceId ? current.over.half : null,
            start: () => {
              workspaceDropCommitted.current = false;
              setWorkspaceDragState({ workspaceId: node.workspaceId, over: null });
            },
            hover: (half) => {
              const drag = workspaceDragRef.current;
              if (drag === null) return;
              setWorkspaceDragState({ ...drag, over: { id: node.workspaceId, half } });
            },
            drop: (half) => {
              const drag = workspaceDragRef.current;
              if (drag === null) return;
              commitWorkspaceDrag(drag, { id: node.workspaceId, half });
            },
            end: () => {
              const drag = workspaceDragRef.current;
              if (drag !== null && drag.over !== null && !workspaceDropCommitted.current) {
                commitWorkspaceDrag(drag, drag.over);
              } else {
                setWorkspaceDragState(null);
                workspaceDropCommitted.current = false;
              }
            }
          };
        };
        const renderNode = (node, depth) => {
          const accountKey = node.kind === "workspace" ? node.workspaceId : node.kind === "ungrouped" ? UNGROUPED_KEY : void 0;
          const childRows = [];
          if (node.expanded) {
            for (const child of node.children) childRows.push(renderNode(child, depth + 1));
            if (accountKey !== void 0) {
              const limit = watermarks[accountKey] ?? 5;
              const shownSessions = [];
              let nonBlank = 0;
              for (const session of node.sessions) {
                if (session.blank) {
                  shownSessions.push(session);
                  continue;
                }
                nonBlank += 1;
                if (nonBlank <= limit) shownSessions.push(session);
              }
              const hiddenCount = node.sessions.length - shownSessions.length;
              for (const session of shownSessions) {
                childRows.push(
                  /* @__PURE__ */ React.createElement(
                    SessionRow,
                    {
                      key: session.id,
                      node: session,
                      depth,
                      t,
                      actions,
                      currentId,
                      useSessionAccess,
                      now,
                      drag: sessionDragProps(accountKey, shownSessions, session)
                    }
                  )
                );
              }
              if (hiddenCount > 0 || (watermarks[accountKey] ?? 0) > 5) {
                const expanded = hiddenCount === 0;
                childRows.push(
                  /* @__PURE__ */ React.createElement(
                    "button",
                    {
                      key: `overflow:${accountKey}`,
                      type: "button",
                      className: "wt-ext-overflow-button",
                      style: { "--wt-ext-indent": `${depth * 12}px` },
                      "data-row-key": `overflow:${accountKey}`,
                      "aria-expanded": expanded,
                      onClick: () => {
                        setWatermarks((current) => {
                          if (expanded) {
                            const next = { ...current };
                            delete next[accountKey];
                            return next;
                          }
                          return { ...current, [accountKey]: (current[accountKey] ?? 5) + 5 };
                        });
                      }
                    },
                    expanded ? t("sessions.collapse") : t("sessions.expand", { n: hiddenCount })
                  )
                );
              }
            }
          }
          if (node.kind === "workspace") {
            const wsDrag = workspaceDragProps(node);
            return /* @__PURE__ */ React.createElement(React.Fragment, { key: node.key }, /* @__PURE__ */ React.createElement(
              WorkspaceHeader,
              {
                node,
                depth,
                t,
                actions,
                useWorkspaceAccess,
                wsDrag,
                markerClass: wsDrag?.marker === "before" ? "wt-ext-drop-before" : wsDrag?.marker === "after" ? "wt-ext-drop-after" : void 0
              }
            ), childRows);
          }
          return /* @__PURE__ */ React.createElement(React.Fragment, { key: node.key }, /* @__PURE__ */ React.createElement(FolderHeader, { node, depth, t, actions }), childRows);
        };
        return /* @__PURE__ */ React.createElement("div", { className: "wt-ext-list", role: "tree", "aria-label": t("section.sessions") }, derived.roots.length === 0 ? /* @__PURE__ */ React.createElement(EmptyState, { archivedOnly: view.archivedFilter === "only", t, actions }) : derived.roots.map((node) => renderNode(node, 0)));
      }
      function FlatList({
        derived,
        t,
        actions,
        useSessionAccess,
        currentId
      }) {
        const [drag, setDrag] = useState(null);
        const dragRef = useRef(null);
        const dropCommitted = useRef(false);
        useNativeDragAcceptance(drag !== null);
        const now = Date.now();
        const setDragState = (next) => {
          dragRef.current = next;
          setDrag(next);
        };
        const commitDrag = (active, over) => {
          if (active === null || dropCommitted.current) return;
          dropCommitted.current = true;
          setDragState(null);
          if (over.id === active.sessionId) return;
          const order = derived.accountOrders[FLAT_SESSION_ORDER_KEY] ?? [];
          const next = sessionDropOrder(order, active.rows, active, over);
          if (next !== void 0) actions.saveSessionOrder(FLAT_SESSION_ORDER_KEY, next);
        };
        const dragProps = (node) => {
          const current = drag;
          const compatible = current !== null && current.pinned === node.pinned;
          return {
            active: compatible,
            marker: current !== null && current.over?.id === node.id ? current.over.half : null,
            start: () => {
              dropCommitted.current = false;
              setDragState({
                accountKey: FLAT_SESSION_ORDER_KEY,
                sessionId: node.id,
                pinned: node.pinned,
                rows: derived.flatSessions,
                over: null
              });
            },
            hover: (half) => {
              const active = dragRef.current;
              if (active === null) return;
              setDragState({ ...active, over: { id: node.id, half: node.blank ? "after" : half } });
            },
            drop: (half) => {
              const active = dragRef.current;
              if (active === null) return;
              commitDrag(active, { id: node.id, half: node.blank ? "after" : half });
            },
            end: () => {
              const active = dragRef.current;
              if (active !== null && active.over !== null && !dropCommitted.current) {
                commitDrag(active, active.over);
              } else {
                setDragState(null);
                dropCommitted.current = false;
              }
            }
          };
        };
        return /* @__PURE__ */ React.createElement("div", { className: "wt-ext-list", role: "tree", "aria-label": t("section.sessions") }, derived.flatSessions.length === 0 ? /* @__PURE__ */ React.createElement(EmptyState, { archivedOnly: derived.archivedFilter === "only", t, actions }) : derived.flatSessions.map((node) => /* @__PURE__ */ React.createElement(
          SessionRow,
          {
            key: node.id,
            node,
            depth: 0,
            t,
            actions,
            currentId,
            useSessionAccess,
            now,
            drag: dragProps(node)
          }
        )));
      }
      function SearchResultRow({
        row,
        currentId,
        t,
        actions,
        useSessionAccess
      }) {
        const canUnarchive = useSessionAccess(row.id, "workspace/unarchiveSession");
        const selected = currentId !== void 0 && row.id === currentId;
        return /* @__PURE__ */ React.createElement(
          "div",
          {
            className: cx(
              "wt-ext-row",
              "wt-ext-search-row-item",
              selected && "wt-ext-selected",
              row.archived && "wt-ext-archived"
            ),
            role: "treeitem",
            tabIndex: 0,
            "aria-selected": selected,
            title: row.archived ? `${row.title}
${t("session.openArchived")}` : row.title,
            onClick: () => {
              actions.openSearchResult(row);
            },
            onKeyDown: (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                actions.openSearchResult(row);
              }
            }
          },
          /* @__PURE__ */ React.createElement("div", { className: "wt-ext-search-heading" }, /* @__PURE__ */ React.createElement("span", { className: "wt-ext-title wt-ext-search-title" }, row.title || t("session.untitled")), row.archived && canUnarchive && /* @__PURE__ */ React.createElement(
            "button",
            {
              type: "button",
              className: "wt-ext-icon-btn wt-ext-icon-btn-small",
              "aria-label": t("session.unarchive"),
              title: t("session.unarchive"),
              onClick: (event) => {
                event.stopPropagation();
                actions.unarchiveSession({ id: row.id });
              }
            },
            /* @__PURE__ */ React.createElement(IconUnarchive, { size: 14 })
          )),
          /* @__PURE__ */ React.createElement("div", { className: "wt-ext-search-meta" }, /* @__PURE__ */ React.createElement("span", { className: "wt-ext-search-workspace" }, row.workspace), typeof row.snippet === "string" && row.snippet !== "" && /* @__PURE__ */ React.createElement("span", { className: "wt-ext-search-snippet" }, row.snippet))
        );
      }
      function SearchResults({
        results,
        loading,
        hasMore,
        t,
        actions,
        useSessionAccess,
        currentId
      }) {
        return /* @__PURE__ */ React.createElement("div", { className: "wt-ext-list", role: "tree", "aria-label": t("search.results") }, results.map((row) => /* @__PURE__ */ React.createElement(
          SearchResultRow,
          {
            key: row.id,
            row,
            currentId,
            t,
            actions,
            useSessionAccess
          }
        )), loading && results.length === 0 && /* @__PURE__ */ React.createElement("div", { className: "wt-ext-loading" }, t("search.pending")), loading && results.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "wt-ext-loading" }, t("search.pending")), !loading && results.length === 0 && /* @__PURE__ */ React.createElement("div", { className: "wt-ext-empty" }, t("search.noMatches")), hasMore && /* @__PURE__ */ React.createElement("div", { className: "wt-ext-loading" }, t("search.hasMore", { n: SEARCH_RESULT_LIMIT })));
      }
      function Browser(props) {
        const {
          wide,
          expandSidebar,
          useSectionScroller,
          useSessions,
          useWorkspaces,
          useSessionStatus,
          usePanelInfo,
          useWorkspaceAccess,
          useSessionAccess,
          t
        } = props;
        const { bindScrollerRef } = useSectionScroller();
        const list = useSessions((state) => state);
        const workspacesSnapshot = useWorkspaces((state) => state);
        const statuses = useSessionStatus((state) => state);
        const panelActive = usePanelInfo((info) => info.activePanelId !== null);
        const [view, setView] = useState(loadViewState);
        const [searchOpen, setSearchOpen] = useState(false);
        const [query, setQuery] = useState("");
        const searchInputRef = useRef(null);
        const [remoteSearch, setRemoteSearch] = useState({
          query: "",
          status: "idle",
          items: [],
          hasMore: false
        });
        const [menu, setMenu] = useState(null);
        const [dialog, setDialog] = useState(null);
        const [toast, setToast] = useState(null);
        const [revealSessionId, setRevealSessionId] = useState(null);
        const toastSeq = useRef(0);
        const latestRef = useRef({ accountOrders: {}, workspaces: [], view });
        const notify = useCallback((key, params, options) => {
          toastSeq.current += 1;
          const error = options?.tone === "error" || key.startsWith("notice.") && !key.endsWith("Success") && key !== "notice.archiveAllDone";
          setToast({
            id: toastSeq.current,
            key,
            params,
            tone: options?.tone ?? (error ? "error" : "success"),
            actions: Array.isArray(options?.actions) ? options.actions : []
          });
        }, []);
        const showArchivedToast = useCallback((sessionId) => {
          notify("toast.archived", void 0, {
            actions: [
              {
                label: t("toast.undo"),
                onClick: () => {
                  api.unarchiveSession(sessionId).catch((error) => {
                    console.warn("workspace-tree-extended: undo archive failed", error);
                    notify("notice.unarchiveFailed");
                  });
                }
              },
              {
                label: t("toast.showArchived"),
                onClick: () => {
                  setView((current) => ({ ...current, archivedFilter: "show" }));
                }
              }
            ]
          });
        }, [notify, t]);
        useEffect(() => {
          saveViewState(view);
        }, [view]);
        useEffect(() => {
          if (toast === null) return void 0;
          const timer = window.setTimeout(() => {
            setToast((current) => current !== null && current.id === toast.id ? null : current);
          }, 4200);
          return () => {
            window.clearTimeout(timer);
          };
        }, [toast]);
        const workspaces = Array.isArray(workspacesSnapshot?.items) ? workspacesSnapshot.items : [];
        const workspaceReady = workspacesSnapshot?.phase === "ready" && workspacesSnapshot.state !== "loading";
        const listReady = list?.phase === "ready";
        const archivedSessionIds = workspacesSnapshot?.archivedSessionIds ?? [];
        const pinnedSessionIds = workspacesSnapshot?.pinnedSessionIds ?? [];
        const rawCurrent = currentRowSessionId(list);
        const currentId = panelActive ? void 0 : rawCurrent;
        const normalizedQuery = query.slice(0, QUERY_MAX_LENGTH).trim();
        const defaultWorkspaceName = t("workspace.defaultName");
        const derived = useMemo(() => deriveWorkspaceView({
          mode: view.groupBy,
          list,
          workspaces,
          statuses,
          pinnedSessionIds,
          archivedSessionIds,
          archivedFilter: view.archivedFilter,
          orderBy: view.orderBy,
          sessionOrderByAccount: view.sessionOrderByAccount,
          groupExpansion: view.groupExpansion,
          defaultWorkspaceName
        }), [
          list,
          workspaces,
          statuses,
          pinnedSessionIds,
          archivedSessionIds,
          view.groupBy,
          view.archivedFilter,
          view.orderBy,
          view.sessionOrderByAccount,
          view.groupExpansion,
          defaultWorkspaceName
        ]);
        latestRef.current = { accountOrders: derived.accountOrders, workspaces, view };
        useEffect(() => {
          if (rawCurrent === void 0 || view.groupBy === "flat") return;
          const groupKey = workspaces.find((workspace) => workspace.sessionIds.includes(rawCurrent))?.workspaceId ?? UNGROUPED_KEY;
          if (hasOwn(view.groupExpansion, groupKey)) return;
          setView((current) => hasOwn(current.groupExpansion, groupKey) ? current : { ...current, groupExpansion: { ...current.groupExpansion, [groupKey]: true } });
        }, [rawCurrent, view.groupBy, view.groupExpansion, workspaces]);
        useEffect(() => {
          if (!workspaceReady) return;
          setView((current) => {
            const keep = /* @__PURE__ */ new Set([
              ...workspaces.map((workspace) => workspace.workspaceId),
              UNGROUPED_KEY,
              FLAT_SESSION_ORDER_KEY
            ]);
            const entries = Object.entries(current.sessionOrderByAccount);
            if (entries.every(([key]) => keep.has(key))) return current;
            return {
              ...current,
              sessionOrderByAccount: Object.fromEntries(entries.filter(([key]) => keep.has(key)))
            };
          });
        }, [workspaceReady, workspaces]);
        useEffect(() => {
          if (normalizedQuery === "") {
            setRemoteSearch({ query: "", status: "idle", items: [], hasMore: false });
            return void 0;
          }
          const controller = new AbortController();
          setRemoteSearch({ query: normalizedQuery, status: "loading", items: [], hasMore: false });
          const timer = window.setTimeout(() => {
            api.searchSessions(normalizedQuery, controller.signal).then((result) => {
              if (controller.signal.aborted) return;
              setRemoteSearch({
                query: normalizedQuery,
                status: "ready",
                items: Array.isArray(result?.items) ? result.items : [],
                hasMore: result?.hasMore === true
              });
            }).catch((error) => {
              if (controller.signal.aborted) return;
              console.warn("workspace-tree-extended: content search failed", error);
              setRemoteSearch({ query: normalizedQuery, status: "error", items: [], hasMore: false });
            });
          }, SEARCH_DEBOUNCE_MS);
          return () => {
            window.clearTimeout(timer);
            controller.abort();
          };
        }, [normalizedQuery]);
        useEffect(() => {
          if (!wide || !searchOpen) return void 0;
          searchInputRef.current?.focus({ preventScroll: true });
          return void 0;
        }, [wide, searchOpen]);
        useEffect(() => {
          if (revealSessionId === null) return void 0;
          const frame = window.requestAnimationFrame(() => {
            const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(revealSessionId) : String(revealSessionId).replace(/["\\]/g, "\\$&");
            const row = document.querySelector(`[data-row-key="session:${escaped}"]`);
            if (row !== null && typeof row.scrollIntoView === "function") {
              row.scrollIntoView({ block: "nearest" });
            }
            setRevealSessionId(null);
          });
          return () => {
            window.cancelAnimationFrame(frame);
          };
        }, [revealSessionId, derived.roots, derived.flatSessions, view.groupBy, view.groupExpansion]);
        const searchResults = useMemo(() => {
          if (normalizedQuery === "") return [];
          const remoteItems = remoteSearch.query === normalizedQuery ? remoteSearch.items : [];
          return mergeSearchResults({
            list,
            workspaces,
            archivedSessionIds,
            archivedFilter: view.archivedFilter,
            query: normalizedQuery,
            remoteItems,
            limit: SEARCH_RESULT_LIMIT,
            defaultWorkspaceName
          });
        }, [
          list,
          workspaces,
          archivedSessionIds,
          view.archivedFilter,
          normalizedQuery,
          remoteSearch,
          defaultWorkspaceName
        ]);
        const searchLoading = normalizedQuery !== "" && (remoteSearch.query !== normalizedQuery || remoteSearch.status === "loading");
        const searchHasMore = normalizedQuery !== "" && (searchResults.length >= SEARCH_RESULT_LIMIT || remoteSearch.query === normalizedQuery && remoteSearch.hasMore);
        const revealSession = (sessionId) => {
          setView((current) => {
            if (current.groupBy === "flat") return current;
            const next = { ...current.groupExpansion };
            const workspace = workspaces.find((item) => item.sessionIds.includes(sessionId));
            if (current.groupBy === "workspace-tree-extended") {
              next[ROOT_KEY] = true;
              if (workspace === void 0) next[UNGROUPED_KEY] = true;
              else {
                for (const key of pathAncestorKeys(workspace, workspaces)) next[key] = true;
              }
            } else if (current.groupBy === "workspace-tree") {
              if (workspace === void 0) next[UNGROUPED_KEY] = true;
              else {
                next[workspace.workspaceId] = true;
                const parents = workspaceParentMap(workspaces);
                for (let parent = parents.get(workspace.workspaceId); parent !== void 0; parent = parents.get(parent)) {
                  next[parent] = true;
                }
              }
            } else if (workspace === void 0) {
              next[UNGROUPED_KEY] = true;
            } else {
              next[workspace.workspaceId] = true;
            }
            return { ...current, groupExpansion: next };
          });
        };
        const actions = {
          openSession(node) {
            if (node.archived) {
              notify("notice.openArchived");
              return;
            }
            revealSession(node.id);
            api.openSession(node.id);
          },
          openSearchResult(row) {
            if (row.archived) {
              notify("notice.openArchived");
              return;
            }
            revealSession(row.id);
            setRevealSessionId(row.id);
            setQuery("");
            setSearchOpen(false);
            api.openSession(row.id);
          },
          toggleGroup(key, expanded) {
            setView((current) => ({
              ...current,
              groupExpansion: { ...current.groupExpansion, [key]: !expanded }
            }));
          },
          startSession(workspaceId) {
            setView((current) => ({
              ...current,
              groupExpansion: { ...current.groupExpansion, [workspaceId]: true }
            }));
            api.startSession(workspaceId);
          },
          openMenu(event, items, label) {
            const rect = event.currentTarget.getBoundingClientRect();
            const up = rect.bottom + 340 > window.innerHeight && rect.top > 340;
            setMenu({
              rect: { top: rect.top, bottom: rect.bottom, right: rect.right },
              up,
              items,
              label
            });
          },
          openContextMenu(event, items, label) {
            setMenu({
              point: { x: event.clientX, y: event.clientY },
              items,
              label
            });
          },
          renameWorkspace(node) {
            setDialog({
              key: `rename-workspace:${node.workspaceId}`,
              kind: "rename-workspace",
              id: node.workspaceId,
              title: t("dialog.renameWorkspaceTitle"),
              label: t("dialog.renameWorkspaceInput"),
              initial: node.label,
              confirmLabel: t("dialog.save")
            });
          },
          deleteWorkspace(node) {
            setDialog({
              key: `delete-workspace:${node.workspaceId}`,
              kind: "delete-workspace",
              id: node.workspaceId,
              title: t("dialog.deleteWorkspaceTitle", { name: node.label }),
              body: t("dialog.deleteWorkspaceBody"),
              confirmLabel: t("dialog.delete"),
              danger: true
            });
          },
          archiveAllSessions(node) {
            api.archiveAllSessions(node.workspaceId).then((archived) => {
              notify("notice.archiveAllDone", { n: Array.isArray(archived) ? archived.length : 0 });
            }).catch((error) => {
              console.warn("workspace-tree-extended: archive all failed", error);
              const code = error?.rpcError?.code;
              notify(code === "workspace/sessions-active" ? "notice.workspaceStillRunning" : "notice.archiveAllFailed");
            });
          },
          renameSession(node) {
            setDialog({
              key: `rename-session:${node.id}`,
              kind: "rename-session",
              id: node.id,
              title: t("dialog.renameSessionTitle"),
              label: t("dialog.renameSessionInput"),
              initial: node.title ?? "",
              confirmLabel: t("dialog.save")
            });
          },
          forkSession(node) {
            api.forkSession(node.id, (childId) => {
              setView((current) => {
                if (current.orderBy !== "manual") return current;
                const latest = latestRef.current;
                const next = { ...current.sessionOrderByAccount };
                for (const [key, ids] of Object.entries(latest.accountOrders)) {
                  if (!ids.includes(node.id)) continue;
                  const base = next[key] ?? ids;
                  if (base.includes(childId)) continue;
                  const at = base.indexOf(node.id);
                  if (at === -1) continue;
                  next[key] = [...base.slice(0, at), childId, ...base.slice(at)];
                }
                return { ...current, sessionOrderByAccount: next };
              });
            }).catch((error) => {
              console.warn("workspace-tree-extended: fork failed", error);
              notify(error instanceof Error && error.name === "SessionForkError" && error.rpcError?.code === "session/migration-required" ? "notice.forkRequiresOpen" : "notice.forkFailed");
            });
          },
          copySessionId(node) {
            api.copyText(node.id).then((ok) => notify(ok ? "notice.copySuccess" : "notice.copyFailed"));
          },
          markSession(node, unread) {
            api.markSession(node.id, unread).catch((error) => {
              console.warn("workspace-tree-extended: update reading state failed", error);
              notify("notice.readingFailed");
            });
          },
          pinSession(node) {
            api.pinSession(node.id).then(() => {
              setView((current) => {
                if (current.orderBy !== "manual") return current;
                const latest = latestRef.current;
                const next = { ...current.sessionOrderByAccount };
                for (const [key, ids] of Object.entries(latest.accountOrders)) {
                  if (!ids.includes(node.id)) continue;
                  const base = next[key] ?? ids;
                  next[key] = [node.id, ...base.filter((id) => id !== node.id)];
                }
                return { ...current, sessionOrderByAccount: next };
              });
            }).catch((error) => {
              console.warn("workspace-tree-extended: pin failed", error);
              notify("notice.pinFailed");
            });
          },
          unpinSession(node) {
            api.unpinSession(node.id).catch((error) => {
              console.warn("workspace-tree-extended: unpin failed", error);
              notify("notice.unpinFailed");
            });
          },
          archiveSession(node) {
            api.archiveSession(node.id).then(() => {
              showArchivedToast(node.id);
            }).catch((error) => {
              console.warn("workspace-tree-extended: archive failed", error);
              if (error instanceof Error && error.name === "WorkspaceArchiveError" && error.rpcError?.code === "workspace/session-active") {
                setDialog({
                  key: `stop-archive:${node.id}`,
                  kind: "stop-archive",
                  id: node.id,
                  title: t("dialog.stopAndArchiveTitle"),
                  body: t("dialog.stopAndArchiveBody"),
                  confirmLabel: t("dialog.stopAndArchiveConfirm"),
                  activity: Array.isArray(error.rpcError?.details?.activity) ? error.rpcError.details.activity : [],
                  danger: true
                });
                return;
              }
              notify("notice.archiveFailed");
            });
          },
          unarchiveSession(node) {
            api.unarchiveSession(node.id).catch((error) => {
              console.warn("workspace-tree-extended: unarchive failed", error);
              notify("notice.unarchiveFailed");
            });
          },
          saveSessionOrder(accountKey, order) {
            setView((current) => {
              const base = latestRef.current.accountOrders;
              return {
                ...current,
                orderBy: "manual",
                sessionOrderByAccount: {
                  ...current.sessionOrderByAccount,
                  ...base,
                  [accountKey]: [...order]
                }
              };
            });
          },
          reorderWorkspace(workspaceId, beforeWorkspaceId) {
            api.insertWorkspaceBefore(workspaceId, beforeWorkspaceId).catch((error) => {
              console.warn("workspace-tree-extended: workspace reorder failed", error);
            });
          },
          leaveArchivedOnly() {
            setView((current) => ({ ...current, archivedFilter: "default" }));
          },
          setGroupBy(mode) {
            setView((current) => ({ ...current, groupBy: normalizeGroupBy(mode) }));
          },
          setOrderBy(mode) {
            setView((current) => {
              if (current.orderBy === mode) return current;
              if (mode === "manual") {
                return {
                  ...current,
                  orderBy: "manual",
                  sessionOrderByAccount: { ...latestRef.current.accountOrders }
                };
              }
              return { ...current, orderBy: "updated", sessionOrderByAccount: {} };
            });
          },
          setArchivedFilter(filter) {
            setView((current) => ({ ...current, archivedFilter: normalizeArchivedFilter(filter) }));
          },
          async addWorkspace() {
            try {
              const path = await api.pickDirectory();
              if (path === null || path === void 0 || path === "") return;
              const workspace = await api.createWorkspace(path);
              if (workspace === null || typeof workspace !== "object") return;
              setView((current) => ({
                ...current,
                groupExpansion: { ...current.groupExpansion, [workspace.workspaceId]: true }
              }));
              api.startSession(workspace.workspaceId);
            } catch (error) {
              console.warn("workspace-tree-extended: add workspace failed", error);
              notify("notice.addFailed");
            }
          }
        };
        const openViewMenu = (event) => {
          const groupItems = [
            { type: "label", key: "group-label", label: t("groupBy.label") },
            {
              key: "group-workspace",
              label: t("groupBy.workspace"),
              selected: view.groupBy === "workspace",
              onSelect: () => {
                actions.setGroupBy("workspace");
              }
            },
            {
              key: "group-workspace-tree",
              label: t("groupBy.workspaceTree"),
              selected: view.groupBy === "workspace-tree",
              onSelect: () => {
                actions.setGroupBy("workspace-tree");
              }
            },
            {
              key: "group-workspace-tree-extended",
              label: t("groupBy.workspaceTreeExtended"),
              selected: view.groupBy === "workspace-tree-extended",
              onSelect: () => {
                actions.setGroupBy("workspace-tree-extended");
              }
            },
            {
              key: "group-flat",
              label: t("groupBy.flat"),
              selected: view.groupBy === "flat",
              onSelect: () => {
                actions.setGroupBy("flat");
              }
            },
            { type: "separator", key: "sep-order" },
            { type: "label", key: "order-label", label: t("orderBy.label") },
            {
              key: "order-manual",
              label: t("orderBy.manual"),
              selected: view.orderBy === "manual",
              onSelect: () => {
                actions.setOrderBy("manual");
              }
            },
            {
              key: "order-updated",
              label: t("orderBy.updated"),
              selected: view.orderBy === "updated",
              onSelect: () => {
                actions.setOrderBy("updated");
              }
            },
            { type: "separator", key: "sep-filter" },
            { type: "label", key: "filter-label", label: t("filterBy.label") },
            {
              key: "filter-hide-archived",
              label: t("filter.hideArchived"),
              selected: view.archivedFilter === "default",
              onSelect: () => {
                actions.setArchivedFilter("default");
              }
            },
            {
              key: "filter-show-archived",
              label: t("filter.showArchived"),
              selected: view.archivedFilter === "show",
              onSelect: () => {
                actions.setArchivedFilter("show");
              }
            },
            {
              key: "filter-only-archived",
              label: t("filter.onlyArchived"),
              selected: view.archivedFilter === "only",
              onSelect: () => {
                actions.setArchivedFilter("only");
              }
            }
          ];
          actions.openMenu(event, groupItems, t("viewOptions.label"));
        };
        const toggleSearch = () => {
          if (!wide) {
            setSearchOpen(true);
            expandSidebar();
            return;
          }
          if (searchOpen) {
            setSearchOpen(false);
            setQuery("");
          } else {
            setSearchOpen(true);
          }
        };
        const clearSearch = () => {
          setQuery("");
          setSearchOpen(false);
        };
        const confirmDialog = async (value) => {
          if (dialog === null) return;
          if (dialog.kind === "rename-workspace") {
            const title = typeof value === "string" ? value.trim() : "";
            if (title === "") return;
            try {
              await api.renameWorkspace(dialog.id, title);
              setDialog(null);
            } catch (error) {
              console.warn("workspace-tree-extended: rename workspace failed", error);
              throw error;
            }
            return;
          }
          if (dialog.kind === "delete-workspace") {
            try {
              await api.deleteWorkspace(dialog.id);
              setDialog(null);
            } catch (error) {
              console.warn("workspace-tree-extended: delete workspace failed", error);
              throw error;
            }
            return;
          }
          if (dialog.kind === "rename-session") {
            const title = typeof value === "string" ? value.trim() : "";
            if (title === "") return;
            try {
              await api.renameSession(dialog.id, title);
              setDialog(null);
            } catch (error) {
              console.warn("workspace-tree-extended: rename session failed", error);
              throw error;
            }
            return;
          }
          if (dialog.kind === "stop-archive") {
            try {
              await api.archiveSession(dialog.id, { stopActivity: true });
              setDialog(null);
              showArchivedToast(dialog.id);
            } catch (error) {
              console.warn("workspace-tree-extended: stop and archive failed", error);
              throw error;
            }
          }
        };
        const showLoading = !listReady || !workspaceReady;
        const searchActive = wide && normalizedQuery !== "";
        return /* @__PURE__ */ React.createElement("div", { className: cx("wt-ext-root", !wide && "wt-ext-rail") }, /* @__PURE__ */ React.createElement("style", null, STYLES), wide ? /* @__PURE__ */ React.createElement("div", { className: cx("wt-ext-header", searchOpen && "wt-ext-header-search") }, searchOpen ? /* @__PURE__ */ React.createElement("div", { className: "wt-ext-search-field wt-ext-search-inline" }, /* @__PURE__ */ React.createElement("span", { className: "wt-ext-search-leading", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement(IconSearch, { size: 11 })), /* @__PURE__ */ React.createElement(
          "input",
          {
            ref: searchInputRef,
            className: "wt-ext-search-input",
            type: "text",
            placeholder: t("search.placeholder"),
            value: query,
            maxLength: QUERY_MAX_LENGTH,
            onChange: (event) => {
              setQuery(event.target.value.slice(0, QUERY_MAX_LENGTH));
            },
            onKeyDown: (event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                clearSearch();
              } else if (event.key === "Enter" && searchResults.length > 0) {
                event.preventDefault();
                actions.openSearchResult(searchResults[0]);
              }
            }
          }
        ), /* @__PURE__ */ React.createElement(
          "button",
          {
            type: "button",
            className: "wt-ext-search-clear",
            "aria-label": t("search.clear"),
            title: t("search.clear"),
            onClick: clearSearch
          },
          /* @__PURE__ */ React.createElement(IconClose, { size: 14 })
        )) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("span", { className: "wt-ext-section-label" }, view.groupBy === "flat" ? t("section.sessions") : t("section.workspaces")), /* @__PURE__ */ React.createElement("div", { className: "wt-ext-actions" }, /* @__PURE__ */ React.createElement(
          "button",
          {
            type: "button",
            className: "wt-ext-icon-btn",
            "aria-label": t("search.aria"),
            "aria-expanded": searchOpen,
            title: t("search.aria"),
            onClick: toggleSearch
          },
          /* @__PURE__ */ React.createElement(IconSearch, { size: 14 })
        ), /* @__PURE__ */ React.createElement(
          "button",
          {
            type: "button",
            className: "wt-ext-icon-btn",
            "aria-label": t("viewOptions.label"),
            "aria-haspopup": "menu",
            title: t("viewOptions.label"),
            onClick: openViewMenu
          },
          /* @__PURE__ */ React.createElement(IconSliders, { size: 16 })
        ), /* @__PURE__ */ React.createElement(
          "button",
          {
            type: "button",
            className: "wt-ext-icon-btn",
            "aria-label": t("workspace.add"),
            title: t("workspace.add"),
            onClick: () => {
              void actions.addWorkspace();
            }
          },
          /* @__PURE__ */ React.createElement(IconPlus, { size: 16 })
        )))) : /* @__PURE__ */ React.createElement("div", { className: "wt-ext-header" }, /* @__PURE__ */ React.createElement("div", { className: "wt-ext-actions" }, /* @__PURE__ */ React.createElement(
          "button",
          {
            type: "button",
            className: "wt-ext-icon-btn",
            "aria-label": t("search.aria"),
            title: t("search.aria"),
            onClick: toggleSearch
          },
          /* @__PURE__ */ React.createElement(IconSearch, { size: 18 })
        ), /* @__PURE__ */ React.createElement(
          "button",
          {
            type: "button",
            className: "wt-ext-icon-btn",
            "aria-label": t("workspace.add"),
            title: t("workspace.add"),
            onClick: () => {
              void actions.addWorkspace();
            }
          },
          /* @__PURE__ */ React.createElement(IconPlus, { size: 18 })
        ))), /* @__PURE__ */ React.createElement(
          "div",
          {
            ref: wide ? bindScrollerRef : void 0,
            className: "wt-ext-list-area",
            "data-sidebar-list-area": ""
          },
          wide && (showLoading ? /* @__PURE__ */ React.createElement("div", { className: "wt-ext-loading" }, t("loading")) : searchActive ? /* @__PURE__ */ React.createElement(
            SearchResults,
            {
              results: searchResults,
              loading: searchLoading,
              hasMore: searchHasMore,
              t,
              actions,
              useSessionAccess,
              currentId
            }
          ) : view.groupBy === "flat" ? /* @__PURE__ */ React.createElement(
            FlatList,
            {
              derived: { ...derived, archivedFilter: view.archivedFilter },
              t,
              actions,
              useSessionAccess,
              currentId
            }
          ) : /* @__PURE__ */ React.createElement(
            GroupedTree,
            {
              derived,
              view,
              workspaces,
              t,
              actions,
              useSessionAccess,
              useWorkspaceAccess,
              currentId
            }
          ))
        ), menu !== null && /* @__PURE__ */ React.createElement(Menu, { menu, onClose: () => {
          setMenu(null);
        } }), dialog !== null && /* @__PURE__ */ React.createElement(
          Dialog,
          {
            key: dialog.key,
            dialog,
            onCancel: () => {
              setDialog(null);
            },
            onConfirm: confirmDialog,
            t
          }
        ), toast !== null && /* @__PURE__ */ React.createElement(Toast, { toast, t, onDismiss: () => setToast(null) }));
      }
      return Browser;
    }
    return {
      inject: ["slots", "locale", "sessions", "workspaces", "uiWorkspace", "uiSession", "uiSession.sessionStatus"],
      apply(ctx) {
        const api = createApi(ctx);
        const Browser = createUi(api);
        ctx.effect(
          () => ctx.locale.register(NS, { zh, en }),
          "workspace-tree-extended: dictionaries"
        );
        ctx.slots.inject("sidebar.workspaces", () => ctx.slots.register(
          {
            name: "sidebar.workspaces",
            priority: -100,
            locale: NS
          },
          Browser
        ));
      }
    };
  }

  // src/client/index.js
  var PACKAGE_ID = "dsh-workspace-tree-extended";
  function install(loader) {
    loader.load({
      id: PACKAGE_ID,
      factory(require2) {
        const React = require2("react");
        let ReactDOM = null;
        try {
          ReactDOM = require2("react-dom");
        } catch {
        }
        return createPlugin(React, ReactDOM);
      }
    });
  }
  if (typeof window !== "undefined" && window.__ModuleLoader__) {
    install(window.__ModuleLoader__);
  }
})();
