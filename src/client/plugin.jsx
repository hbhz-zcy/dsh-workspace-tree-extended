import {
  FLAT_SESSION_ORDER_KEY,
  ROOT_KEY,
  SEARCH_RESULT_LIMIT,
  UNGROUPED_KEY,
  currentRowSessionId,
  deriveWorkspaceView,
  mergeSearchResults,
  normalizeArchivedFilter,
  normalizeGroupBy,
  normalizeOrderBy,
  pathAncestorKeys,
  workspaceParentMap,
} from './tree.js'
import { STYLES } from './styles.js'
import { en, zh } from './locales.js'

/** Reorder one visible Session section without dropping hidden account members. */
function sessionDropOrder(order, rows, drag, over) {
  const source = rows.find(row => row.id === drag.sessionId)
  const target = rows.find(row => row.id === over.id)
  if (source === undefined || target === undefined || source.blank
    || source.pinned !== drag.pinned || target.pinned !== drag.pinned
    || source.id === target.id || !order.includes(source.id) || !order.includes(target.id)) return undefined
  const section = rows.filter(row => row.pinned === drag.pinned)
  const sourceIndex = section.findIndex(row => row.id === source.id)
  const withoutSource = section.filter(row => row.id !== source.id)
  const insertAt = withoutSource.findIndex(row => row.id === target.id) + (over.half === 'after' ? 1 : 0)
  if (insertAt === sourceIndex) return undefined
  const next = order.filter(id => id !== source.id)
  const targetIndex = next.indexOf(target.id)
  if (targetIndex === -1) return undefined
  next.splice(targetIndex + (over.half === 'after' ? 1 : 0), 0, source.id)
  const blank = rows.find(row => row.blank)?.id
  return blank === undefined ? next : [blank, ...next.filter(id => id !== blank)]
}

/**
 * Build the client plugin object. React is supplied by the module loader and
 * JSX below resolves to this parameter; no Harness Client package is imported.
 */
export function createPlugin(React, ReactDOM) {
  const { useState, useEffect, useMemo, useRef, useCallback } = React
  const NS = 'workspaceTreeExtended'
  const STORAGE_KEY = 'dsh.workspaceTreeExtended.view.v2'
  const SEARCH_DEBOUNCE_MS = 250
  const QUERY_MAX_LENGTH = 500

  const cx = (...parts) => parts.filter(Boolean).join(' ')
  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key)

  function defaultViewState() {
    return {
      groupBy: 'workspace-tree',
      orderBy: 'updated',
      archivedFilter: 'default',
      groupExpansion: {},
      sessionOrderByAccount: {},
    }
  }

  function normalizeBooleanRecord(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => typeof entry === 'boolean'))
  }

  function normalizeOrderRecord(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
    const result = {}
    for (const [key, list] of Object.entries(value)) {
      if (!Array.isArray(list)) continue
      result[key] = list.filter(id => typeof id === 'string')
    }
    return result
  }

  function loadViewState() {
    try {
      if (typeof localStorage === 'undefined') return defaultViewState()
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw === null) return defaultViewState()
      const data = JSON.parse(raw)
      if (data === null || typeof data !== 'object' || Array.isArray(data)) return defaultViewState()
      return {
        groupBy: normalizeGroupBy(data.groupBy),
        orderBy: normalizeOrderBy(data.orderBy),
        archivedFilter: normalizeArchivedFilter(data.archivedFilter),
        groupExpansion: normalizeBooleanRecord(data.groupExpansion),
        sessionOrderByAccount: normalizeOrderRecord(data.sessionOrderByAccount),
      }
    } catch {
      return defaultViewState()
    }
  }

  function saveViewState(view) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(view))
    } catch {
      // Storage can be denied or full; the browser still works in memory.
    }
  }

  function createApi(ctx) {
    return {
      openSession(sessionId) {
        try {
          ctx.uiWorkspace.openSession(sessionId)
        } catch (error) {
          console.warn('workspace-tree-extended: open session failed', error)
        }
      },
      startSession(workspaceId) {
        try {
          ctx.uiWorkspace.startSession(workspaceId)
        } catch (error) {
          console.warn('workspace-tree-extended: start session failed', error)
        }
      },
      pickDirectory() {
        return ctx.uiWorkspace.pickDirectory()
      },
      createWorkspace(path) {
        return ctx.workspaces.create({ path })
      },
      renameWorkspace(workspaceId, title) {
        return ctx.workspaces.rename(workspaceId, title)
      },
      deleteWorkspace(workspaceId) {
        return ctx.workspaces.delete(workspaceId)
      },
      insertWorkspaceBefore(workspaceId, beforeWorkspaceId) {
        return ctx.workspaces.insertBefore(workspaceId, beforeWorkspaceId)
      },
      archiveSession(sessionId, options) {
        return ctx.uiWorkspace.archiveSession(sessionId, options)
      },
      unarchiveSession(sessionId) {
        return ctx.uiWorkspace.unarchiveSession(sessionId)
      },
      pinSession(sessionId) {
        return ctx.uiWorkspace.pinSession(sessionId)
      },
      unpinSession(sessionId) {
        return ctx.uiWorkspace.unpinSession(sessionId)
      },
      archiveAllSessions(workspaceId) {
        return ctx.uiWorkspace.archiveAllSessions(workspaceId)
      },
      forkSession(sessionId, onCreated) {
        return ctx.uiWorkspace.forkSession(sessionId, onCreated, { allowMigration: false })
      },
      async renameSession(sessionId, title) {
        const result = await ctx.sessions.using(
          sessionId,
          { source: 'workspaceOperation' },
          reference => reference.binding.session.rename(title),
        )
        if (!result?.ok) throw new Error(result?.error?.message ?? 'session rename failed')
        return result
      },
      async searchSessions(query, signal) {
        const result = await ctx.sessions.search(query, signal)
        if (!result?.ok) throw new Error(result?.error?.message ?? 'session search failed')
        return result.value ?? result
      },
      async copyText(text) {
        try {
          await navigator.clipboard.writeText(text)
          return true
        } catch {
          return false
        }
      },
      markSession(sessionId, unread) {
        return ctx.uiSession.sessionStatus.mark(sessionId, unread)
      },
    }
  }

  function createUi(api) {
    const portal = node => (
      ReactDOM !== null
      && typeof ReactDOM.createPortal === 'function'
      && typeof document !== 'undefined'
    ) ? ReactDOM.createPortal(node, document.body) : node

    const rowHalf = (event) => {
      const rect = event.currentTarget.getBoundingClientRect()
      return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
    }

    function useNativeDragAcceptance(active) {
      useEffect(() => {
        if (!active) return undefined
        const accept = (event) => { event.preventDefault() }
        document.addEventListener('dragover', accept)
        document.addEventListener('drop', accept)
        return () => {
          document.removeEventListener('dragover', accept)
          document.removeEventListener('drop', accept)
        }
      }, [active])
    }

    function Icon({ size = 16, className, children }) {
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={className}
        >
          {children}
        </svg>
      )
    }
    const IconFolderClosed = ({ size = 16, className }) => (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
        <path vectorEffect="non-scaling-stroke" d="M1.50439 3.11059C1.50439 2.55831 1.95211 2.1106 2.50439 2.1106H5.43389C5.67773 2.1106 5.91318 2.19969 6.09593 2.36113L7.71649 3.79265C7.89924 3.95409 8.1347 4.04319 8.3785 4.04319H13.4958C14.0481 4.04319 14.4958 4.4909 14.4958 5.04319V12.8894C14.4958 13.4417 14.0481 13.8894 13.4958 13.8894H2.50439C1.95211 13.8894 1.50439 13.4417 1.50439 12.8894V4.04319V3.11059Z" stroke="currentColor" />
        <path vectorEffect="non-scaling-stroke" d="M3.63501 7.66614H12.3647" stroke="currentColor" />
      </svg>
    )
    const IconFolderOpen = ({ size = 16, className }) => (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
        <path d="M2.55912 7.93683C2.67584 7.49906 3.0723 7.19446 3.52536 7.19446H13.6491C14.3061 7.19446 14.7846 7.81725 14.6153 8.45209L13.4411 12.856C13.3244 13.2938 12.9279 13.5984 12.4748 13.5984H2.35113C1.69411 13.5984 1.21562 12.9756 1.38489 12.3407L2.55912 7.93683Z" fill="currentColor" opacity="0.16" />
        <path d="M13.6491 6.69446C14.6346 6.69453 15.3522 7.62895 15.0983 8.58118L13.9245 12.9845C13.7494 13.6412 13.1539 14.0988 12.4743 14.0988H2.35126C1.36574 14.0988 0.648153 13.1643 0.902044 12.212L2.07587 7.80774C2.25102 7.15128 2.84567 6.69455 3.52509 6.69446H13.6491ZM3.52509 7.69446C3.29865 7.69455 3.10004 7.84674 3.04169 8.06555L1.86786 12.4698C1.78345 12.7872 2.02285 13.0988 2.35126 13.0988H12.4743C12.7007 13.0988 12.8992 12.9463 12.9577 12.7277L14.1325 8.32336C14.2171 8.00598 13.9776 7.69453 13.6491 7.69446H3.52509Z" fill="currentColor" />
        <path d="M4.7666 1.90137C5.13227 1.90144 5.48571 2.03525 5.75977 2.27734L7.27246 3.61328C7.36379 3.69382 7.48174 3.73828 7.60352 3.73828H12.3994C13.2276 3.73841 13.8993 4.41005 13.8994 5.23828V6.7168C13.8183 6.70327 13.735 6.69436 13.6494 6.69434H12.8994V5.23828C12.8993 4.96233 12.6754 4.73841 12.3994 4.73828H7.60352C7.23781 4.73828 6.88446 4.60438 6.61035 4.3623L5.09766 3.02637C5.00636 2.94576 4.88838 2.90144 4.7666 2.90137H2.0498C1.77366 2.90137 1.5498 3.12523 1.5498 3.40137V9.78223L0.902344 12.2119C0.648452 13.1642 1.36604 14.0986 2.35156 14.0986H2.0498C1.2214 14.0986 0.549838 13.427 0.549805 12.5986V3.40137C0.549805 2.57294 1.22138 1.90137 2.0498 1.90137H4.7666Z" fill="currentColor" />
      </svg>
    )
    const IconChevron = ({ size = 14 }) => (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M5.5 4.5C5.5 4.40714 5.52586 4.31612 5.57467 4.23713C5.62349 4.15815 5.69334 4.09431 5.77639 4.05279C5.85945 4.01126 5.95242 3.99368 6.0449 4.00202C6.13738 4.01036 6.22572 4.04429 6.3 4.1L10.967 7.6C11.0291 7.64657 11.0795 7.70697 11.1142 7.77639C11.1489 7.84582 11.167 7.92238 11.167 8C11.167 8.07762 11.1489 8.15418 11.1142 8.22361C11.0795 8.29303 11.0291 8.35343 10.967 8.4L6.3 11.9C6.22572 11.9557 6.13738 11.9896 6.0449 11.998C5.95242 12.0063 5.85945 11.9887 5.77639 11.9472C5.69334 11.9057 5.62349 11.8419 5.57467 11.7629C5.52586 11.6839 5.5 11.5929 5.5 11.5V4.5Z" fill="currentColor" />
      </svg>
    )
    const IconSearch = ({ size = 16 }) => (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" strokeWidth="1" aria-hidden="true">
        <path vectorEffect="non-scaling-stroke" d="M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z" stroke="currentColor" />
        <path vectorEffect="non-scaling-stroke" d="M10.2991 10.3933L14.7783 14.8725" stroke="currentColor" />
      </svg>
    )
    const IconSliders = ({ size = 16 }) => (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" strokeWidth="1" aria-hidden="true">
        <path vectorEffect="non-scaling-stroke" d="M1.5 5H8.5M11.5 5H14.5M1.5 11H4.5M7.5 11H14.5" stroke="currentColor" />
        <circle vectorEffect="non-scaling-stroke" cx="10" cy="5" r="1.5" stroke="currentColor" />
        <circle vectorEffect="non-scaling-stroke" cx="6" cy="11" r="1.5" stroke="currentColor" />
      </svg>
    )
    const IconPlus = ({ size = 16 }) => (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" strokeWidth="1" aria-hidden="true">
        <path d="M5.54492 2.06738C5.91034 2.06754 6.26318 2.20149 6.53711 2.44336L7.94043 3.68164V4.7998C7.71462 4.74105 7.50367 4.63139 7.32617 4.47461L5.87598 3.19238C5.78477 3.11185 5.66658 3.06754 5.54492 3.06738H2.94922C2.67322 3.06738 2.44946 3.29145 2.44922 3.56738V12.4326C2.44927 12.7087 2.67311 12.9326 2.94922 12.9326H12.9326C13.2086 12.9325 13.4326 12.7086 13.4326 12.4326V8.53613H14.4326V12.4326C14.4326 13.2609 13.7609 13.9325 12.9326 13.9326H2.94922C2.12083 13.9326 1.44927 13.261 1.44922 12.4326V3.56738C1.44946 2.73916 2.12094 2.06738 2.94922 2.06738H5.54492Z" fill="currentColor" />
        <path vectorEffect="non-scaling-stroke" d="M9.75977 4.50208H14.5509" stroke="currentColor" />
        <path vectorEffect="non-scaling-stroke" d="M12.1492 6.89758L12.1492 2.10642" stroke="currentColor" />
      </svg>
    )
    const IconMore = ({ size = 16 }) => (
      <Icon size={size}>
        <circle cx="3.5" cy="8" r="1" fill="currentColor" stroke="none" />
        <circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" />
        <circle cx="12.5" cy="8" r="1" fill="currentColor" stroke="none" />
      </Icon>
    )
    const IconNewChat = ({ size = 14 }) => (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" strokeWidth="1" aria-hidden="true">
        <path vectorEffect="non-scaling-stroke" d="M2.37091 11.2501C1.58745 9.89288 1.32067 8.29835 1.61969 6.76006C1.91872 5.22177 2.76342 3.8433 3.99826 2.87846C5.2331 1.91362 6.77494 1.42737 8.33988 1.50925C9.90482 1.59113 11.3875 2.23562 12.5149 3.32406C13.6425 4.41269 14.3387 5.87206 14.4754 7.4334C14.612 8.99474 14.18 10.5529 13.2587 11.8209C12.3375 13.0888 10.9891 13.9813 9.46194 14.3337C8.18691 14.628 6.85895 14.5294 5.64989 14.0605C5.1712 13.8748 4.76962 13.4932 4.26534 13.3967C3.67413 13.2835 2.95257 13.5598 2.03794 14.3337" stroke="currentColor" />
        <path vectorEffect="non-scaling-stroke" d="M8 5V11" stroke="currentColor" />
        <path vectorEffect="non-scaling-stroke" d="M5 8H11" stroke="currentColor" />
      </svg>
    )
    const IconClose = ({ size = 14 }) => (
      <Icon size={size}>
        <path d="m4 4 8 8M12 4l-8 8" />
      </Icon>
    )
    const IconCheck = ({ size = 14 }) => (
      <Icon size={size}>
        <path d="m3 8.5 3.2 3.2L13 4.7" />
      </Icon>
    )
    const IconPin = ({ size = 12 }) => (
      <Icon size={size}>
        <path d="M9.4 2.6 13.4 6.6l-1.5.4-1.1 2.8-1.7 1.7-1.2-1.2-2.5 2.5-.9-.9 2.5-2.5-1.2-1.2L7.9 6.5l2.8-1.1.4-1.5Z" />
      </Icon>
    )
    const IconArchive = ({ size = 14 }) => (
      <Icon size={size}>
        <path d="M2.5 5.5h11v7.2h-11zM2 3h12v2.5H2z" />
        <path d="M5.2 8.8h5.6" />
      </Icon>
    )
    const IconUnarchive = ({ size = 14 }) => (
      <Icon size={size}>
        <path d="M2.5 5.5h11v7.2H2.5zM2 3h12v2.5H2z" />
        <path d="M8 11V7.4M6.2 9.1 8 7.3l1.8 1.8" />
      </Icon>
    )
    const IconEdit = ({ size = 14 }) => (
      <Icon size={size}>
        <path d="M3 13l.7-3.1L11.4 2.2l2.4 2.4L6.1 12.3 3 13Z" />
        <path d="M9.9 3.7 12.3 6.1" />
      </Icon>
    )
    const IconTrash = ({ size = 14 }) => (
      <Icon size={size}>
        <path d="M2.8 4.5h10.4M5.5 4.5V2.8h5v1.7M4.2 4.5l.7 8.7h6.2l.7-8.7M6.7 7v4M9.3 7v4" />
      </Icon>
    )
    const IconFork = ({ size = 14 }) => (
      <Icon size={size}>
        <circle cx="4" cy="3.2" r="1.4" />
        <circle cx="11.5" cy="6.2" r="1.4" />
        <circle cx="4" cy="12.8" r="1.4" />
        <path d="M4 4.6v6.8M5.4 7.8h2.6a2 2 0 0 0 2-2V6.2" />
      </Icon>
    )
    const IconCopy = ({ size = 14 }) => (
      <Icon size={size}>
        <rect x="2.8" y="5" width="7.7" height="8" rx="1.3" />
        <path d="M5.5 4.2V3.2A1.2 1.2 0 0 1 6.7 2h5.1A1.2 1.2 0 0 1 13 3.2v6.3a1.2 1.2 0 0 1-1.2 1.2h-.9" />
      </Icon>
    )
    const IconMarkRead = ({ size = 14 }) => (
      <Icon size={size}>
        <rect x="2.3" y="3.5" width="11.4" height="9" rx="1.5" />
        <path d="m3.4 5.3 4.6 3.4 4.6-3.4" />
      </Icon>
    )
    const IconMarkUnread = ({ size = 14 }) => (
      <Icon size={size}>
        <rect x="2.3" y="3.5" width="11.4" height="9" rx="1.5" />
        <path d="m3.4 5.3 4.6 3.4 4.6-3.4" />
        <circle cx="12.5" cy="3.5" r="1.8" fill="currentColor" stroke="none" />
      </Icon>
    )

    function relativeTimeLabel(updatedAt, now, t) {
      const diff = Math.max(0, now - updatedAt)
      const minutes = Math.floor(diff / 60000)
      if (minutes < 1) return t('time.now')
      if (minutes < 60) return t('time.min', { n: minutes })
      const hours = Math.floor(minutes / 60)
      if (hours < 24) return t('time.hour', { n: hours })
      return t('time.day', { n: Math.floor(hours / 24) })
    }

    function OngoingLoader({ size = 14 }) {
      const style = {
        width: `${size}px`,
        height: `${size}px`,
        '--wt-ext-spinner-stroke': `${size / 12}px`,
        '--wt-ext-spinner-inset': `${size / 16}px`,
      }
      return (
        <span className="wt-ext-spinner" data-state="ongoing" style={style} aria-hidden="true">
          <span className="wt-ext-spinner-track" />
          <span className="wt-ext-spinner-rotor">
            <span className="wt-ext-spinner-clip" data-side="left"><span className="wt-ext-spinner-arc" /></span>
            <span className="wt-ext-spinner-clip" data-side="right"><span className="wt-ext-spinner-arc" /></span>
          </span>
        </span>
      )
    }

    function sessionDotClass(node) {
      if (node.archived) return undefined
      if (node.pendingInteraction !== undefined) return 'wt-ext-dot-waiting'
      if (node.running || node.runningSubagentCount > 0) return 'wt-ext-dot-running'
      if (node.failed) return 'wt-ext-dot-failed'
      if (node.completed) return 'wt-ext-dot-done'
      return undefined
    }

    function statusLabel(node, t) {
      if (node.pendingInteraction === 'approval') return t('status.waitingApproval')
      if (node.pendingInteraction === 'plan-review') return t('status.planReview')
      if (node.pendingInteraction === 'question') return t('status.waitingAnswer')
      if (node.pendingInteraction !== undefined) return t('status.waiting')
      if (node.running || node.runningSubagentCount > 0) return t('status.running')
      if (node.failed) return t('status.failed')
      if (node.completed) return t('status.done')
      return undefined
    }

    function Menu({ menu, onClose }) {
      const ref = useRef(null)
      useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose()
            return
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
            const buttons = ref.current === null
              ? []
              : Array.from(ref.current.querySelectorAll('button:not(:disabled)'))
            if (buttons.length === 0) return
            event.preventDefault()
            const current = buttons.indexOf(document.activeElement)
            let next = 0
            if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % buttons.length
            else if (event.key === 'ArrowUp') next = current < 0 ? buttons.length - 1 : (current - 1 + buttons.length) % buttons.length
            else if (event.key === 'End') next = buttons.length - 1
            buttons[next]?.focus({ preventScroll: true })
          }
        }
        const onDown = (event) => {
          if (ref.current !== null && !ref.current.contains(event.target)) onClose()
        }
        document.addEventListener('keydown', onKey)
        document.addEventListener('mousedown', onDown, true)
        return () => {
          document.removeEventListener('keydown', onKey)
          document.removeEventListener('mousedown', onDown, true)
        }
      }, [onClose])
      useEffect(() => {
        const opener = document.activeElement
        const first = ref.current?.querySelector('button:not(:disabled)')
        first?.focus({ preventScroll: true })
        return () => {
          if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
        }
      }, [menu])
      let style
      if (menu.point !== undefined) {
        const estimatedHeight = Math.min(360, menu.items.reduce((sum, item) => (
          sum + (item.type === 'label' ? 24 : item.type === 'separator' ? 9 : 32)
        ), 12))
        const estimatedWidth = 220
        const left = Math.max(8, Math.min(menu.point.x, window.innerWidth - estimatedWidth - 8))
        const top = menu.point.y + estimatedHeight > window.innerHeight - 8
          ? Math.max(8, menu.point.y - estimatedHeight)
          : menu.point.y
        style = { left: `${left}px`, top: `${top}px` }
      } else {
        const { rect, up } = menu
        style = {
          ...(up
            ? { bottom: `${Math.max(8, window.innerHeight - rect.top + 4)}px` }
            : { top: `${rect.bottom + 4}px` }),
          right: `${Math.max(8, window.innerWidth - rect.right)}px`,
        }
      }
      const content = (
        <div ref={ref} className="wt-ext-menu" role="menu" aria-label={menu.label} style={style}>
          {menu.items.map((item, index) => {
            if (item.type === 'label') {
              return <div key={item.key ?? `label-${index}`} className="wt-ext-menu-label">{item.label}</div>
            }
            if (item.type === 'separator') {
              return <div key={item.key ?? `separator-${index}`} className="wt-ext-menu-separator" role="separator" />
            }
            return (
              <button
                key={item.key ?? `item-${index}`}
                type="button"
                role={item.selected === undefined ? 'menuitem' : 'menuitemradio'}
                aria-checked={item.selected === undefined ? undefined : item.selected === true}
                className={cx('wt-ext-menu-item', item.danger && 'wt-ext-danger')}
                disabled={item.disabled === true}
                onClick={() => {
                  onClose()
                  item.onSelect?.()
                }}
              >
                <span className="wt-ext-menu-check">
                  {item.selected === true ? <IconCheck size={14} /> : null}
                </span>
                <span className="wt-ext-menu-item-label">{item.label}</span>
              </button>
            )
          })}
        </div>
      )
      return portal(content)
    }

    function activityLine(entry, t) {
      const items = Array.isArray(entry?.items) ? entry.items : []
      const names = items.map(item => item?.label ?? item?.id ?? '').filter(Boolean).join(', ')
      const n = items.length
      if (entry?.kind === 'turn') return t('archive.turn')
      if (entry?.kind === 'subagent') return t('archive.subagents', { n, names })
      if (entry?.kind === 'job') return t('archive.jobs', { n, names })
      if (entry?.kind === 'schedule') return t('archive.schedules', { n, names })
      return t('archive.other', { n, kind: String(entry?.kind ?? '') })
    }

    function Dialog({ dialog, onCancel, onConfirm, t }) {
      const [value, setValue] = useState(dialog.initial ?? '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const inputRef = useRef(null)
      const confirmRef = useRef(null)
      useEffect(() => {
        if (inputRef.current !== null) inputRef.current.focus()
        else confirmRef.current?.focus()
      }, [])
      useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            if (!busy) onCancel()
          }
        }
        document.addEventListener('keydown', onKey)
        return () => { document.removeEventListener('keydown', onKey) }
      }, [busy, onCancel])
      const hasInput = typeof dialog.label === 'string'
      const empty = hasInput && value.trim() === ''
      const cancel = () => {
        if (!busy) onCancel()
      }
      const confirm = () => {
        if (busy || empty) return
        setBusy(true)
        setError(null)
        Promise.resolve()
          .then(() => onConfirm(hasInput ? value.trim() : undefined))
          .then(() => { setBusy(false) })
          .catch((reason) => {
            setBusy(false)
            setError(reason instanceof Error ? reason.message : String(reason))
          })
      }
      const content = (
        <div
          className="wt-ext-dialog-overlay"
          onMouseDown={(event) => { if (event.target === event.currentTarget) cancel() }}
        >
          <div className="wt-ext-dialog" role="dialog" aria-modal="true" aria-label={dialog.title}>
            <h2 className="wt-ext-dialog-title">{dialog.title}</h2>
            {dialog.body !== undefined && <p className="wt-ext-dialog-body">{dialog.body}</p>}
            {Array.isArray(dialog.activity) && dialog.activity.length > 0 && (
              <ul className="wt-ext-activity" aria-label={t('dialog.activity')}>
                {dialog.activity.map((entry, index) => (
                  <li key={`${entry?.kind ?? 'activity'}-${index}`}>{activityLine(entry, t)}</li>
                ))}
              </ul>
            )}
            {hasInput && (
              <input
                ref={inputRef}
                className="wt-ext-dialog-input"
                type="text"
                aria-label={dialog.label}
                placeholder={dialog.label}
                value={value}
                onChange={(event) => { setValue(event.target.value) }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    confirm()
                  }
                }}
              />
            )}
            {error !== null && <div className="wt-ext-dialog-error" role="alert">{error}</div>}
            <div className="wt-ext-dialog-actions">
              <button type="button" className="wt-ext-btn" disabled={busy} onClick={cancel}>
                {t('dialog.cancel')}
              </button>
              <button
                ref={confirmRef}
                type="button"
                className={cx('wt-ext-btn', dialog.danger ? 'wt-ext-btn-danger' : 'wt-ext-btn-primary')}
                disabled={empty || busy}
                onClick={confirm}
              >
                {busy ? t('dialog.working') : dialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )
      return portal(content)
    }

    function Toast({ toast, t, onDismiss }) {
      const isError = toast.tone === 'error'
      return portal(
        <div
          className={cx('wt-ext-toast', isError && 'wt-ext-toast-error')}
          role={isError ? 'alert' : 'status'}
          aria-live={isError ? 'assertive' : 'polite'}
        >
          <span>{t(toast.key, toast.params)}</span>
          {Array.isArray(toast.actions) && toast.actions.length > 0 && (
            <span className="wt-ext-toast-actions">
              {toast.actions.map((action, index) => (
                <button
                  key={`${action.label}-${index}`}
                  type="button"
                  className="wt-ext-toast-action"
                  onClick={() => {
                    onDismiss()
                    action.onClick()
                  }}
                >
                  {action.label}
                </button>
              ))}
            </span>
          )}
        </div>,
      )
    }

    function SessionRow({
      node, depth, t, actions, currentId, useSessionAccess, now, drag,
    }) {
      const canPin = useSessionAccess(node.id, node.pinned ? 'workspace/unpinSession' : 'workspace/pinSession')
      const canRename = useSessionAccess(node.id, 'session/rename')
      const canFork = useSessionAccess(node.id, 'session/fork')
      const canArchive = useSessionAccess(node.id, node.archived ? 'workspace/unarchiveSession' : 'workspace/archiveSession')
      const canMarkRead = useSessionAccess(node.id, 'sessionStatus/mark')
      const canReorder = useSessionAccess(node.id, 'workspace/insertSessionBefore')
      const displayTitle = node.blank ? t('session.new') : (node.title || t('session.untitled'))
      const selected = currentId !== undefined && node.id === currentId
      const runningPrimary = !node.archived
        && node.pendingInteraction === undefined
        && (node.running || node.runningSubagentCount > 0)
      const dotClass = runningPrimary ? undefined : sessionDotClass(node)
      const items = []
      if (!node.blank && canPin && !node.archived) {
        items.push({
          key: 'pin',
          label: t(node.pinned ? 'session.unpin' : 'session.pin'),
          onSelect: () => { node.pinned ? actions.unpinSession(node) : actions.pinSession(node) },
        })
      }
      if (!node.blank && canRename) {
        items.push({ key: 'rename', label: t('session.rename'), onSelect: () => { actions.renameSession(node) } })
      }
      if (!node.blank && canMarkRead && !node.archived) {
        items.push({
          key: 'read-state',
          label: t(node.completed ? 'session.markRead' : 'session.markUnread'),
          onSelect: () => { actions.markSession(node, !node.completed) },
        })
      }
      if (!node.blank && canFork) {
        items.push({ key: 'fork', label: t('session.fork'), onSelect: () => { actions.forkSession(node) } })
      }
      items.push({ key: 'copy', label: t('session.copyId'), onSelect: () => { actions.copySessionId(node) } })
      if (!node.blank && canArchive) {
        items.push(
          { type: 'separator', key: 'sep-archive' },
          {
            key: 'archive',
            label: t(node.archived ? 'session.unarchive' : 'session.archive'),
            onSelect: () => { node.archived ? actions.unarchiveSession(node) : actions.archiveSession(node) },
          },
        )
      }
      const canDrag = canReorder && !node.blank && !node.archived && drag !== undefined
      const dragHandlers = canDrag ? {
        draggable: true,
        onDragStart: (event) => {
          event.stopPropagation()
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', node.id)
          try { event.dataTransfer.setData('application/x-dsh-session', node.id) } catch { /* non-critical MIME */ }
          drag.start(event)
        },
        onDragEnd: () => { drag.end() },
        onDragOver: drag.active ? (event) => {
          event.preventDefault()
          event.stopPropagation()
          event.dataTransfer.dropEffect = 'move'
          drag.hover(rowHalf(event))
        } : undefined,
        onDrop: drag.active ? (event) => {
          event.preventDefault()
          event.stopPropagation()
          drag.drop(rowHalf(event))
        } : undefined,
      } : {}
      const markerClass = drag?.marker === 'before'
        ? 'wt-ext-drop-before'
        : drag?.marker === 'after'
          ? 'wt-ext-drop-after'
          : undefined
      return (
        <div
          className={cx(
            'wt-ext-row',
            'wt-ext-session-row',
            selected && 'wt-ext-selected',
            node.archived && 'wt-ext-archived',
            markerClass,
          )}
          style={{ '--wt-ext-indent': `${depth * 12}px` }}
          role="treeitem"
          tabIndex={0}
          aria-selected={selected}
          aria-disabled={node.archived || undefined}
          data-row-key={`session:${node.id}`}
          title={node.archived ? `${displayTitle}\n${t('session.openArchived')}` : displayTitle}
          onClick={() => { actions.openSession(node) }}
          onContextMenu={(event) => {
            event.preventDefault()
            event.stopPropagation()
            actions.openContextMenu(event, items, t('session.menu', { name: displayTitle }))
          }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              actions.openSession(node)
            }
          }}
          {...dragHandlers}
        >
          <span className="wt-ext-folder-cell">
            {runningPrimary
              ? <span className="wt-ext-status" title={statusLabel(node, t)}><OngoingLoader /></span>
              : dotClass !== undefined
                ? <span className={cx('wt-ext-dot', dotClass)} title={statusLabel(node, t)} />
                : null}
          </span>
          <span className="wt-ext-title">{displayTitle}</span>
          <span className="wt-ext-row-meta">
            {node.pinned && <span className="wt-ext-pin" title={t('session.pin')}><IconPin size={12} /></span>}
            {!node.blank && <span className="wt-ext-time">{relativeTimeLabel(node.updatedAt, now, t)}</span>}
          </span>
          <span className="wt-ext-row-actions">
            {!node.blank && !node.archived && canPin && (
              <button
                type="button"
                className="wt-ext-icon-btn wt-ext-icon-btn-small"
                aria-label={t(node.pinned ? 'session.unpin' : 'session.pin')}
                title={t(node.pinned ? 'session.unpin' : 'session.pin')}
                onClick={(event) => {
                  event.stopPropagation()
                  node.pinned ? actions.unpinSession(node) : actions.pinSession(node)
                }}
              >
                <IconPin size={13} />
              </button>
            )}
            {!node.blank && canArchive && !node.archived && (
              <button
                type="button"
                className="wt-ext-icon-btn wt-ext-icon-btn-small"
                aria-label={t('session.archive')}
                title={t('session.archive')}
                onClick={(event) => {
                  event.stopPropagation()
                  actions.archiveSession(node)
                }}
              >
                <IconArchive size={14} />
              </button>
            )}
            {node.archived && canArchive && (
              <button
                type="button"
                className="wt-ext-icon-btn wt-ext-icon-btn-small"
                aria-label={t('session.unarchive')}
                title={t('session.unarchive')}
                onClick={(event) => {
                  event.stopPropagation()
                  actions.unarchiveSession(node)
                }}
              >
                <IconUnarchive size={14} />
              </button>
            )}
            <button
              type="button"
              className="wt-ext-icon-btn wt-ext-icon-btn-small"
              aria-label={t('session.menu', { name: displayTitle })}
              aria-haspopup="menu"
              title={t('action.more')}
              onClick={(event) => {
                event.stopPropagation()
                actions.openMenu(event, items, t('session.menu', { name: displayTitle }))
              }}
            >
              <IconMore size={14} />
            </button>
          </span>
        </div>
      )
    }

    function WorkspaceHeader({
      node, depth, t, actions, useWorkspaceAccess, wsDrag, markerClass,
    }) {
      const canCreate = useWorkspaceAccess(node.workspaceId, 'session/create')
      const canRename = useWorkspaceAccess(node.workspaceId, 'workspace/rename')
      const canDelete = useWorkspaceAccess(node.workspaceId, 'workspace/delete')
      const canArchiveAll = useWorkspaceAccess(node.workspaceId, 'workspace/archiveAllSessions')
      const canReorder = useWorkspaceAccess(node.workspaceId, 'workspace/insertBefore')
      const active = node.children.some(child => child.containsCurrent)
        || (node.expanded && node.containsCurrent)
      const items = []
      if (canRename) items.push({ key: 'rename', label: t('workspace.rename'), onSelect: () => { actions.renameWorkspace(node) } })
      if (canArchiveAll) items.push({ key: 'archive-all', label: t('workspace.archiveAll'), onSelect: () => { actions.archiveAllSessions(node) } })
      if (canDelete) {
        items.push(
          { type: 'separator', key: 'sep-delete' },
          { key: 'delete', label: t('workspace.delete'), danger: true, onSelect: () => { actions.deleteWorkspace(node) } },
        )
      }
      const canDrag = canReorder && wsDrag !== undefined
      const dragHandlers = canDrag ? {
        draggable: true,
        onDragStart: (event) => {
          event.stopPropagation()
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', node.workspaceId)
          wsDrag.start(event)
        },
        onDragEnd: () => { wsDrag.end() },
        onDragOver: wsDrag.active ? (event) => {
          event.preventDefault()
          event.stopPropagation()
          event.dataTransfer.dropEffect = 'move'
          wsDrag.hover(rowHalf(event))
        } : undefined,
        onDrop: wsDrag.active ? (event) => {
          event.preventDefault()
          event.stopPropagation()
          wsDrag.drop(rowHalf(event))
        } : undefined,
      } : {}
      return (
        <div
          className={cx(
            'wt-ext-row',
            'wt-ext-folder-row',
            markerClass,
          )}
          style={{ '--wt-ext-indent': `${depth * 12}px` }}
          role="treeitem"
          tabIndex={0}
          aria-expanded={node.expanded}
          data-row-key={`workspace:${node.key}`}
          title={node.path ?? node.label}
          onClick={() => { actions.toggleGroup(node.key, node.expanded) }}
          onContextMenu={(event) => {
            if (items.length === 0) return
            event.preventDefault()
            event.stopPropagation()
            actions.openContextMenu(event, items, t('workspace.menu', { name: node.label }))
          }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              actions.toggleGroup(node.key, node.expanded)
            }
          }}
          {...dragHandlers}
        >
          <span className={cx('wt-ext-folder-cell', active && 'wt-ext-folder-active')}>
            {node.expanded ? <IconFolderOpen size={16} className="wt-ext-folder" /> : <IconFolderClosed size={16} className="wt-ext-folder" />}
          </span>
          <span className={cx('wt-ext-chevron', node.expanded && 'wt-ext-chevron-open')}><IconChevron /></span>
          <span className="wt-ext-title">{node.label}</span>
          <span className="wt-ext-row-actions">
            {canCreate && (
              <button
                type="button"
                className="wt-ext-icon-btn wt-ext-icon-btn-small"
                aria-label={t('workspace.newSession', { name: node.label })}
                title={t('action.newSession')}
                onClick={(event) => {
                  event.stopPropagation()
                  actions.startSession(node.workspaceId)
                }}
              >
                <IconNewChat size={14} />
              </button>
            )}
            {items.length > 0 && (
              <button
                type="button"
                className="wt-ext-icon-btn wt-ext-icon-btn-small"
                aria-label={t('workspace.menu', { name: node.label })}
                aria-haspopup="menu"
                title={t('action.more')}
                onClick={(event) => {
                  event.stopPropagation()
                  actions.openMenu(event, items, t('workspace.menu', { name: node.label }))
                }}
              >
                <IconMore size={14} />
              </button>
            )}
          </span>
        </div>
      )
    }

    function FolderHeader({ node, depth, t, actions }) {
      const label = node.kind === 'root'
        ? t('group.root')
        : node.kind === 'ungrouped'
          ? t('group.ungrouped')
          : node.label
      const title = node.kind === 'root' ? t('group.rootHint') : (node.path ?? label)
      const active = node.kind === 'ungrouped'
        && node.expanded
        && node.containsCurrent
      return (
        <div
          className={cx('wt-ext-row', 'wt-ext-folder-row')}
          style={{ '--wt-ext-indent': `${depth * 12}px` }}
          role="treeitem"
          tabIndex={0}
          aria-expanded={node.expanded}
          data-row-key={`folder:${node.key}`}
          title={title}
          onClick={() => { actions.toggleGroup(node.key, node.expanded) }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              actions.toggleGroup(node.key, node.expanded)
            }
          }}
        >
          <span className={cx('wt-ext-folder-cell', active && 'wt-ext-folder-active')}>
            {node.expanded ? <IconFolderOpen size={16} className="wt-ext-folder" /> : <IconFolderClosed size={16} className="wt-ext-folder" />}
          </span>
          <span className={cx('wt-ext-chevron', node.expanded && 'wt-ext-chevron-open')}><IconChevron /></span>
          <span className={cx('wt-ext-title', (node.kind === 'root' || node.kind === 'folder') && 'wt-ext-virtual-label')}>
            {label}
          </span>
        </div>
      )
    }

    function EmptyState({ archivedOnly, t, actions }) {
      return (
        <div className="wt-ext-empty" data-row-key="empty">
          <span>{t(archivedOnly ? 'empty.noneArchived' : 'empty.none')}</span>
          {archivedOnly && (
            <button type="button" className="wt-ext-empty-action" onClick={actions.leaveArchivedOnly}>
              {t('empty.viewOthers')}
            </button>
          )}
        </div>
      )
    }

    function GroupedTree({
      derived, view, workspaces, t, actions, useSessionAccess, useWorkspaceAccess, currentId,
    }) {
      const [sessionDrag, setSessionDrag] = useState(null)
      const sessionDragRef = useRef(null)
      const sessionDropCommitted = useRef(false)
      const [workspaceDrag, setWorkspaceDrag] = useState(null)
      const workspaceDragRef = useRef(null)
      const workspaceDropCommitted = useRef(false)
      const [watermarks, setWatermarks] = useState({})
      const mode = view.groupBy
      const parents = useMemo(() => {
        if (mode === 'workspace-tree') return workspaceParentMap(workspaces)
        return new Map(workspaces.map(workspace => [workspace.workspaceId, undefined]))
      }, [mode, workspaces])
      const allowWorkspaceDrag = mode !== 'workspace-tree-extended'
      useNativeDragAcceptance(sessionDrag !== null || workspaceDrag !== null)
      const now = Date.now()
      useEffect(() => {
        setWatermarks({})
      }, [view.groupBy, view.orderBy, view.archivedFilter])

      const setSessionDragState = (next) => {
        sessionDragRef.current = next
        setSessionDrag(next)
      }
      const setWorkspaceDragState = (next) => {
        workspaceDragRef.current = next
        setWorkspaceDrag(next)
      }
      const commitSessionDrag = (active, over) => {
        if (active === null || sessionDropCommitted.current) return
        sessionDropCommitted.current = true
        setSessionDragState(null)
        if (over.id === active.sessionId) return
        const order = derived.accountOrders[active.accountKey] ?? []
        const next = sessionDropOrder(order, active.rows, active, over)
        if (next !== undefined) actions.saveSessionOrder(active.accountKey, next)
      }
      const commitWorkspaceDrag = (active, over) => {
        if (active === null || workspaceDropCommitted.current) return
        workspaceDropCommitted.current = true
        setWorkspaceDragState(null)
        const owner = parents.get(active.workspaceId)
        const siblings = workspaces.filter(workspace => parents.get(workspace.workspaceId) === owner)
        const rowIndex = siblings.findIndex(workspace => workspace.workspaceId === over.id)
        if (rowIndex === -1) return
        const anchor = over.half === 'before' ? over.id : siblings[rowIndex + 1]?.workspaceId
        if (anchor === active.workspaceId) return
        const sourceIndex = siblings.findIndex(workspace => workspace.workspaceId === active.workspaceId)
        const anchorIndex = anchor === undefined
          ? siblings.length
          : siblings.findIndex(workspace => workspace.workspaceId === anchor)
        if (sourceIndex !== -1 && (anchorIndex === sourceIndex || anchorIndex === sourceIndex + 1)) return
        actions.reorderWorkspace(active.workspaceId, anchor)
      }
      const sessionDragProps = (accountKey, rows, node) => {
        const current = sessionDrag
        const sameGroup = current !== null && current.accountKey === accountKey
        const compatible = sameGroup && current.pinned === node.pinned
        return {
          active: compatible,
          marker: sameGroup && current.over?.id === node.id ? current.over.half : null,
          start: () => {
            sessionDropCommitted.current = false
            setSessionDragState({
              accountKey,
              sessionId: node.id,
              pinned: node.pinned,
              rows,
              over: null,
            })
          },
          hover: (half) => {
            const active = sessionDragRef.current
            if (active === null) return
            setSessionDragState({ ...active, over: { id: node.id, half: node.blank ? 'after' : half } })
          },
          drop: (half) => {
            const active = sessionDragRef.current
            if (active === null) return
            commitSessionDrag(active, { id: node.id, half: node.blank ? 'after' : half })
          },
          end: () => {
            const active = sessionDragRef.current
            if (active !== null && active.over !== null && !sessionDropCommitted.current) {
              commitSessionDrag(active, active.over)
            } else {
              setSessionDragState(null)
              sessionDropCommitted.current = false
            }
          },
        }
      }
      const workspaceDragProps = (node) => {
        if (!allowWorkspaceDrag) return undefined
        const current = workspaceDrag
        const active = current !== null && parents.get(current.workspaceId) === parents.get(node.workspaceId)
        return {
          active,
          marker: active && current.over?.id === node.workspaceId ? current.over.half : null,
          start: () => {
            workspaceDropCommitted.current = false
            setWorkspaceDragState({ workspaceId: node.workspaceId, over: null })
          },
          hover: (half) => {
            const drag = workspaceDragRef.current
            if (drag === null) return
            setWorkspaceDragState({ ...drag, over: { id: node.workspaceId, half } })
          },
          drop: (half) => {
            const drag = workspaceDragRef.current
            if (drag === null) return
            commitWorkspaceDrag(drag, { id: node.workspaceId, half })
          },
          end: () => {
            const drag = workspaceDragRef.current
            if (drag !== null && drag.over !== null && !workspaceDropCommitted.current) {
              commitWorkspaceDrag(drag, drag.over)
            } else {
              setWorkspaceDragState(null)
              workspaceDropCommitted.current = false
            }
          },
        }
      }

      const renderNode = (node, depth) => {
        const accountKey = node.kind === 'workspace'
          ? node.workspaceId
          : node.kind === 'ungrouped'
            ? UNGROUPED_KEY
            : undefined
        const childRows = []
        if (node.expanded) {
          for (const child of node.children) childRows.push(renderNode(child, depth + 1))
          if (accountKey !== undefined) {
            const limit = watermarks[accountKey] ?? 5
            const shownSessions = []
            let nonBlank = 0
            for (const session of node.sessions) {
              if (session.blank) {
                shownSessions.push(session)
                continue
              }
              nonBlank += 1
              if (nonBlank <= limit) shownSessions.push(session)
            }
            const hiddenCount = node.sessions.length - shownSessions.length
            for (const session of shownSessions) {
              childRows.push(
                <SessionRow
                  key={session.id}
                  node={session}
                  depth={depth}
                  t={t}
                  actions={actions}
                  currentId={currentId}
                  useSessionAccess={useSessionAccess}
                  now={now}
                  drag={sessionDragProps(accountKey, shownSessions, session)}
                />,
              )
            }
            if (hiddenCount > 0 || (watermarks[accountKey] ?? 0) > 5) {
              const expanded = hiddenCount === 0
              childRows.push(
                <button
                  key={`overflow:${accountKey}`}
                  type="button"
                  className="wt-ext-overflow-button"
                  style={{ '--wt-ext-indent': `${depth * 12}px` }}
                  data-row-key={`overflow:${accountKey}`}
                  aria-expanded={expanded}
                  onClick={() => {
                    setWatermarks((current) => {
                      if (expanded) {
                        const next = { ...current }
                        delete next[accountKey]
                        return next
                      }
                      return { ...current, [accountKey]: (current[accountKey] ?? 5) + 5 }
                    })
                  }}
                >
                  {expanded
                    ? t('sessions.collapse')
                    : t('sessions.expand', { n: hiddenCount })}
                </button>,
              )
            }
          }
        }
        if (node.kind === 'workspace') {
          const wsDrag = workspaceDragProps(node)
          return (
            <React.Fragment key={node.key}>
              <WorkspaceHeader
                node={node}
                depth={depth}
                t={t}
                actions={actions}
                useWorkspaceAccess={useWorkspaceAccess}
                wsDrag={wsDrag}
                markerClass={wsDrag?.marker === 'before'
                  ? 'wt-ext-drop-before'
                  : wsDrag?.marker === 'after' ? 'wt-ext-drop-after' : undefined}
              />
              {childRows}
            </React.Fragment>
          )
        }
        return (
          <React.Fragment key={node.key}>
            <FolderHeader node={node} depth={depth} t={t} actions={actions} />
            {childRows}
          </React.Fragment>
        )
      }

      return (
        <div className="wt-ext-list" role="tree" aria-label={t('section.sessions')}>
          {derived.roots.length === 0
            ? <EmptyState archivedOnly={view.archivedFilter === 'only'} t={t} actions={actions} />
            : derived.roots.map(node => renderNode(node, 0))}
        </div>
      )
    }

    function FlatList({
      derived, t, actions, useSessionAccess, currentId,
    }) {
      const [drag, setDrag] = useState(null)
      const dragRef = useRef(null)
      const dropCommitted = useRef(false)
      useNativeDragAcceptance(drag !== null)
      const now = Date.now()
      const setDragState = (next) => {
        dragRef.current = next
        setDrag(next)
      }
      const commitDrag = (active, over) => {
        if (active === null || dropCommitted.current) return
        dropCommitted.current = true
        setDragState(null)
        if (over.id === active.sessionId) return
        const order = derived.accountOrders[FLAT_SESSION_ORDER_KEY] ?? []
        const next = sessionDropOrder(order, active.rows, active, over)
        if (next !== undefined) actions.saveSessionOrder(FLAT_SESSION_ORDER_KEY, next)
      }
      const dragProps = (node) => {
        const current = drag
        const compatible = current !== null && current.pinned === node.pinned
        return {
          active: compatible,
          marker: current !== null && current.over?.id === node.id ? current.over.half : null,
          start: () => {
            dropCommitted.current = false
            setDragState({
              accountKey: FLAT_SESSION_ORDER_KEY,
              sessionId: node.id,
              pinned: node.pinned,
              rows: derived.flatSessions,
              over: null,
            })
          },
          hover: (half) => {
            const active = dragRef.current
            if (active === null) return
            setDragState({ ...active, over: { id: node.id, half: node.blank ? 'after' : half } })
          },
          drop: (half) => {
            const active = dragRef.current
            if (active === null) return
            commitDrag(active, { id: node.id, half: node.blank ? 'after' : half })
          },
          end: () => {
            const active = dragRef.current
            if (active !== null && active.over !== null && !dropCommitted.current) {
              commitDrag(active, active.over)
            } else {
              setDragState(null)
              dropCommitted.current = false
            }
          },
        }
      }
      return (
        <div className="wt-ext-list" role="tree" aria-label={t('section.sessions')}>
          {derived.flatSessions.length === 0
            ? <EmptyState archivedOnly={derived.archivedFilter === 'only'} t={t} actions={actions} />
            : derived.flatSessions.map(node => (
              <SessionRow
                key={node.id}
                node={node}
                depth={0}
                t={t}
                actions={actions}
                currentId={currentId}
                useSessionAccess={useSessionAccess}
                now={now}
                drag={dragProps(node)}
              />
            ))}
        </div>
      )
    }

    function SearchResultRow({
      row, currentId, t, actions, useSessionAccess,
    }) {
      const canUnarchive = useSessionAccess(row.id, 'workspace/unarchiveSession')
      const selected = currentId !== undefined && row.id === currentId
      return (
        <div
          className={cx(
            'wt-ext-row',
            'wt-ext-search-row-item',
            selected && 'wt-ext-selected',
            row.archived && 'wt-ext-archived',
          )}
          role="treeitem"
          tabIndex={0}
          aria-selected={selected}
          title={row.archived ? `${row.title}\n${t('session.openArchived')}` : row.title}
          onClick={() => { actions.openSearchResult(row) }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              actions.openSearchResult(row)
            }
          }}
        >
          <div className="wt-ext-search-heading">
            <span className="wt-ext-title wt-ext-search-title">{row.title || t('session.untitled')}</span>
            {row.archived && canUnarchive && (
              <button
                type="button"
                className="wt-ext-icon-btn wt-ext-icon-btn-small"
                aria-label={t('session.unarchive')}
                title={t('session.unarchive')}
                onClick={(event) => {
                  event.stopPropagation()
                  actions.unarchiveSession({ id: row.id })
                }}
              >
                <IconUnarchive size={14} />
              </button>
            )}
          </div>
          <div className="wt-ext-search-meta">
            <span className="wt-ext-search-workspace">{row.workspace}</span>
            {typeof row.snippet === 'string' && row.snippet !== '' && (
              <span className="wt-ext-search-snippet">{row.snippet}</span>
            )}
          </div>
        </div>
      )
    }

    function SearchResults({
      results, loading, hasMore, t, actions, useSessionAccess, currentId,
    }) {
      return (
        <div className="wt-ext-list" role="tree" aria-label={t('search.results')}>
          {results.map(row => (
            <SearchResultRow
              key={row.id}
              row={row}
              currentId={currentId}
              t={t}
              actions={actions}
              useSessionAccess={useSessionAccess}
            />
          ))}
          {loading && results.length === 0 && <div className="wt-ext-loading">{t('search.pending')}</div>}
          {loading && results.length > 0 && <div className="wt-ext-loading">{t('search.pending')}</div>}
          {!loading && results.length === 0 && <div className="wt-ext-empty">{t('search.noMatches')}</div>}
          {hasMore && <div className="wt-ext-loading">{t('search.hasMore', { n: SEARCH_RESULT_LIMIT })}</div>}
        </div>
      )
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
        t,
      } = props
      const { bindScrollerRef } = useSectionScroller()
      const list = useSessions(state => state)
      const workspacesSnapshot = useWorkspaces(state => state)
      const statuses = useSessionStatus(state => state)
      const panelActive = usePanelInfo(info => info.activePanelId !== null)
      const [view, setView] = useState(loadViewState)
      const [searchOpen, setSearchOpen] = useState(false)
      const [query, setQuery] = useState('')
      const searchInputRef = useRef(null)
      const [remoteSearch, setRemoteSearch] = useState({
        query: '',
        status: 'idle',
        items: [],
        hasMore: false,
      })
      const [menu, setMenu] = useState(null)
      const [dialog, setDialog] = useState(null)
      const [toast, setToast] = useState(null)
      const [revealSessionId, setRevealSessionId] = useState(null)
      const toastSeq = useRef(0)
      const latestRef = useRef({ accountOrders: {}, workspaces: [], view })

      const notify = useCallback((key, params, options) => {
        toastSeq.current += 1
        const error = options?.tone === 'error'
          || (key.startsWith('notice.') && !key.endsWith('Success') && key !== 'notice.archiveAllDone')
        setToast({
          id: toastSeq.current,
          key,
          params,
          tone: options?.tone ?? (error ? 'error' : 'success'),
          actions: Array.isArray(options?.actions) ? options.actions : [],
        })
      }, [])

      const showArchivedToast = useCallback((sessionId) => {
        notify('toast.archived', undefined, {
          actions: [
            {
              label: t('toast.undo'),
              onClick: () => {
                api.unarchiveSession(sessionId).catch((error) => {
                  console.warn('workspace-tree-extended: undo archive failed', error)
                  notify('notice.unarchiveFailed')
                })
              },
            },
            {
              label: t('toast.showArchived'),
              onClick: () => { setView(current => ({ ...current, archivedFilter: 'show' })) },
            },
          ],
        })
      }, [notify, t])

      useEffect(() => {
        saveViewState(view)
      }, [view])

      useEffect(() => {
        if (toast === null) return undefined
        const timer = window.setTimeout(() => {
          setToast(current => current !== null && current.id === toast.id ? null : current)
        }, 4200)
        return () => { window.clearTimeout(timer) }
      }, [toast])

      const workspaces = Array.isArray(workspacesSnapshot?.items) ? workspacesSnapshot.items : []
      const workspaceReady = workspacesSnapshot?.phase === 'ready' && workspacesSnapshot.state !== 'loading'
      const listReady = list?.phase === 'ready'
      const archivedSessionIds = workspacesSnapshot?.archivedSessionIds ?? []
      const pinnedSessionIds = workspacesSnapshot?.pinnedSessionIds ?? []
      const rawCurrent = currentRowSessionId(list)
      const currentId = panelActive ? undefined : rawCurrent
      const normalizedQuery = query.slice(0, QUERY_MAX_LENGTH).trim()
      const defaultWorkspaceName = t('workspace.defaultName')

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
        defaultWorkspaceName,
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
        defaultWorkspaceName,
      ])
      latestRef.current = { accountOrders: derived.accountOrders, workspaces, view }

      useEffect(() => {
        if (rawCurrent === undefined || view.groupBy === 'flat') return
        const groupKey = workspaces.find(workspace => workspace.sessionIds.includes(rawCurrent))?.workspaceId
          ?? UNGROUPED_KEY
        if (hasOwn(view.groupExpansion, groupKey)) return
        setView(current => (
          hasOwn(current.groupExpansion, groupKey)
            ? current
            : { ...current, groupExpansion: { ...current.groupExpansion, [groupKey]: true } }
        ))
      }, [rawCurrent, view.groupBy, view.groupExpansion, workspaces])

      useEffect(() => {
        if (!workspaceReady) return
        setView((current) => {
          const keep = new Set([
            ...workspaces.map(workspace => workspace.workspaceId),
            UNGROUPED_KEY,
            FLAT_SESSION_ORDER_KEY,
          ])
          const entries = Object.entries(current.sessionOrderByAccount)
          if (entries.every(([key]) => keep.has(key))) return current
          return {
            ...current,
            sessionOrderByAccount: Object.fromEntries(entries.filter(([key]) => keep.has(key))),
          }
        })
      }, [workspaceReady, workspaces])

      useEffect(() => {
        if (normalizedQuery === '') {
          setRemoteSearch({ query: '', status: 'idle', items: [], hasMore: false })
          return undefined
        }
        const controller = new AbortController()
        setRemoteSearch({ query: normalizedQuery, status: 'loading', items: [], hasMore: false })
        const timer = window.setTimeout(() => {
          api.searchSessions(normalizedQuery, controller.signal)
            .then((result) => {
              if (controller.signal.aborted) return
              setRemoteSearch({
                query: normalizedQuery,
                status: 'ready',
                items: Array.isArray(result?.items) ? result.items : [],
                hasMore: result?.hasMore === true,
              })
            })
            .catch((error) => {
              if (controller.signal.aborted) return
              console.warn('workspace-tree-extended: content search failed', error)
              setRemoteSearch({ query: normalizedQuery, status: 'error', items: [], hasMore: false })
            })
        }, SEARCH_DEBOUNCE_MS)
        return () => {
          window.clearTimeout(timer)
          controller.abort()
        }
      }, [normalizedQuery])

      useEffect(() => {
        if (!wide || !searchOpen) return undefined
        searchInputRef.current?.focus({ preventScroll: true })
        return undefined
      }, [wide, searchOpen])

      useEffect(() => {
        if (revealSessionId === null) return undefined
        const frame = window.requestAnimationFrame(() => {
          const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(revealSessionId)
            : String(revealSessionId).replace(/["\\]/g, '\\$&')
          const row = document.querySelector(`[data-row-key="session:${escaped}"]`)
          if (row !== null && typeof row.scrollIntoView === 'function') {
            row.scrollIntoView({ block: 'nearest' })
          }
          setRevealSessionId(null)
        })
        return () => { window.cancelAnimationFrame(frame) }
      }, [revealSessionId, derived.roots, derived.flatSessions, view.groupBy, view.groupExpansion])

      const searchResults = useMemo(() => {
        if (normalizedQuery === '') return []
        const remoteItems = remoteSearch.query === normalizedQuery ? remoteSearch.items : []
        return mergeSearchResults({
          list,
          workspaces,
          archivedSessionIds,
          archivedFilter: view.archivedFilter,
          query: normalizedQuery,
          remoteItems,
          limit: SEARCH_RESULT_LIMIT,
          defaultWorkspaceName,
        })
      }, [
        list,
        workspaces,
        archivedSessionIds,
        view.archivedFilter,
        normalizedQuery,
        remoteSearch,
        defaultWorkspaceName,
      ])
      const searchLoading = normalizedQuery !== ''
        && (remoteSearch.query !== normalizedQuery || remoteSearch.status === 'loading')
      const searchHasMore = normalizedQuery !== ''
        && (searchResults.length >= SEARCH_RESULT_LIMIT
          || (remoteSearch.query === normalizedQuery && remoteSearch.hasMore))

      const revealSession = (sessionId) => {
        setView((current) => {
          if (current.groupBy === 'flat') return current
          const next = { ...current.groupExpansion }
          const workspace = workspaces.find(item => item.sessionIds.includes(sessionId))
          if (current.groupBy === 'workspace-tree-extended') {
            next[ROOT_KEY] = true
            if (workspace === undefined) next[UNGROUPED_KEY] = true
            else {
              for (const key of pathAncestorKeys(workspace, workspaces)) next[key] = true
            }
          } else if (current.groupBy === 'workspace-tree') {
            if (workspace === undefined) next[UNGROUPED_KEY] = true
            else {
              next[workspace.workspaceId] = true
              const parents = workspaceParentMap(workspaces)
              for (let parent = parents.get(workspace.workspaceId); parent !== undefined; parent = parents.get(parent)) {
                next[parent] = true
              }
            }
          } else if (workspace === undefined) {
            next[UNGROUPED_KEY] = true
          } else {
            next[workspace.workspaceId] = true
          }
          return { ...current, groupExpansion: next }
        })
      }

      const actions = {
        openSession(node) {
          if (node.archived) {
            notify('notice.openArchived')
            return
          }
          revealSession(node.id)
          api.openSession(node.id)
        },
        openSearchResult(row) {
          if (row.archived) {
            notify('notice.openArchived')
            return
          }
          revealSession(row.id)
          setRevealSessionId(row.id)
          setQuery('')
          setSearchOpen(false)
          api.openSession(row.id)
        },
        toggleGroup(key, expanded) {
          setView(current => ({
            ...current,
            groupExpansion: { ...current.groupExpansion, [key]: !expanded },
          }))
        },
        startSession(workspaceId) {
          setView(current => ({
            ...current,
            groupExpansion: { ...current.groupExpansion, [workspaceId]: true },
          }))
          api.startSession(workspaceId)
        },
        openMenu(event, items, label) {
          const rect = event.currentTarget.getBoundingClientRect()
          const up = rect.bottom + 340 > window.innerHeight && rect.top > 340
          setMenu({
            rect: { top: rect.top, bottom: rect.bottom, right: rect.right },
            up,
            items,
            label,
          })
        },
        openContextMenu(event, items, label) {
          setMenu({
            point: { x: event.clientX, y: event.clientY },
            items,
            label,
          })
        },
        renameWorkspace(node) {
          setDialog({
            key: `rename-workspace:${node.workspaceId}`,
            kind: 'rename-workspace',
            id: node.workspaceId,
            title: t('dialog.renameWorkspaceTitle'),
            label: t('dialog.renameWorkspaceInput'),
            initial: node.label,
            confirmLabel: t('dialog.save'),
          })
        },
        deleteWorkspace(node) {
          setDialog({
            key: `delete-workspace:${node.workspaceId}`,
            kind: 'delete-workspace',
            id: node.workspaceId,
            title: t('dialog.deleteWorkspaceTitle', { name: node.label }),
            body: t('dialog.deleteWorkspaceBody'),
            confirmLabel: t('dialog.delete'),
            danger: true,
          })
        },
        archiveAllSessions(node) {
          api.archiveAllSessions(node.workspaceId)
            .then((archived) => {
              notify('notice.archiveAllDone', { n: Array.isArray(archived) ? archived.length : 0 })
            })
            .catch((error) => {
              console.warn('workspace-tree-extended: archive all failed', error)
              const code = error?.rpcError?.code
              notify(code === 'workspace/sessions-active'
                ? 'notice.workspaceStillRunning'
                : 'notice.archiveAllFailed')
            })
        },
        renameSession(node) {
          setDialog({
            key: `rename-session:${node.id}`,
            kind: 'rename-session',
            id: node.id,
            title: t('dialog.renameSessionTitle'),
            label: t('dialog.renameSessionInput'),
            initial: node.title ?? '',
            confirmLabel: t('dialog.save'),
          })
        },
        forkSession(node) {
          api.forkSession(node.id, (childId) => {
            setView((current) => {
              if (current.orderBy !== 'manual') return current
              const latest = latestRef.current
              const next = { ...current.sessionOrderByAccount }
              for (const [key, ids] of Object.entries(latest.accountOrders)) {
                if (!ids.includes(node.id)) continue
                const base = next[key] ?? ids
                if (base.includes(childId)) continue
                const at = base.indexOf(node.id)
                if (at === -1) continue
                next[key] = [...base.slice(0, at), childId, ...base.slice(at)]
              }
              return { ...current, sessionOrderByAccount: next }
            })
          }).catch((error) => {
            console.warn('workspace-tree-extended: fork failed', error)
            notify(error instanceof Error && error.name === 'SessionForkError'
              && error.rpcError?.code === 'session/migration-required'
              ? 'notice.forkRequiresOpen'
              : 'notice.forkFailed')
          })
        },
        copySessionId(node) {
          api.copyText(node.id).then(ok => notify(ok ? 'notice.copySuccess' : 'notice.copyFailed'))
        },
        markSession(node, unread) {
          api.markSession(node.id, unread).catch((error) => {
            console.warn('workspace-tree-extended: update reading state failed', error)
            notify('notice.readingFailed')
          })
        },
        pinSession(node) {
          api.pinSession(node.id)
            .then(() => {
              setView((current) => {
                if (current.orderBy !== 'manual') return current
                const latest = latestRef.current
                const next = { ...current.sessionOrderByAccount }
                for (const [key, ids] of Object.entries(latest.accountOrders)) {
                  if (!ids.includes(node.id)) continue
                  const base = next[key] ?? ids
                  next[key] = [node.id, ...base.filter(id => id !== node.id)]
                }
                return { ...current, sessionOrderByAccount: next }
              })
            })
            .catch((error) => {
              console.warn('workspace-tree-extended: pin failed', error)
              notify('notice.pinFailed')
            })
        },
        unpinSession(node) {
          api.unpinSession(node.id).catch((error) => {
            console.warn('workspace-tree-extended: unpin failed', error)
            notify('notice.unpinFailed')
          })
        },
        archiveSession(node) {
          api.archiveSession(node.id)
            .then(() => { showArchivedToast(node.id) })
            .catch((error) => {
              console.warn('workspace-tree-extended: archive failed', error)
              if (error instanceof Error && error.name === 'WorkspaceArchiveError'
                && error.rpcError?.code === 'workspace/session-active') {
                setDialog({
                  key: `stop-archive:${node.id}`,
                  kind: 'stop-archive',
                  id: node.id,
                  title: t('dialog.stopAndArchiveTitle'),
                  body: t('dialog.stopAndArchiveBody'),
                  confirmLabel: t('dialog.stopAndArchiveConfirm'),
                  activity: Array.isArray(error.rpcError?.details?.activity)
                    ? error.rpcError.details.activity
                    : [],
                  danger: true,
                })
                return
              }
              notify('notice.archiveFailed')
            })
        },
        unarchiveSession(node) {
          api.unarchiveSession(node.id).catch((error) => {
            console.warn('workspace-tree-extended: unarchive failed', error)
            notify('notice.unarchiveFailed')
          })
        },
        saveSessionOrder(accountKey, order) {
          setView((current) => {
            const base = latestRef.current.accountOrders
            return {
              ...current,
              orderBy: 'manual',
              sessionOrderByAccount: {
                ...current.sessionOrderByAccount,
                ...base,
                [accountKey]: [...order],
              },
            }
          })
        },
        reorderWorkspace(workspaceId, beforeWorkspaceId) {
          api.insertWorkspaceBefore(workspaceId, beforeWorkspaceId).catch((error) => {
            console.warn('workspace-tree-extended: workspace reorder failed', error)
          })
        },
        leaveArchivedOnly() {
          setView(current => ({ ...current, archivedFilter: 'default' }))
        },
        setGroupBy(mode) {
          setView(current => ({ ...current, groupBy: normalizeGroupBy(mode) }))
        },
        setOrderBy(mode) {
          setView((current) => {
            if (current.orderBy === mode) return current
            if (mode === 'manual') {
              return {
                ...current,
                orderBy: 'manual',
                sessionOrderByAccount: { ...latestRef.current.accountOrders },
              }
            }
            return { ...current, orderBy: 'updated', sessionOrderByAccount: {} }
          })
        },
        setArchivedFilter(filter) {
          setView(current => ({ ...current, archivedFilter: normalizeArchivedFilter(filter) }))
        },
        async addWorkspace() {
          try {
            const path = await api.pickDirectory()
            if (path === null || path === undefined || path === '') return
            const workspace = await api.createWorkspace(path)
            if (workspace === null || typeof workspace !== 'object') return
            setView(current => ({
              ...current,
              groupExpansion: { ...current.groupExpansion, [workspace.workspaceId]: true },
            }))
            api.startSession(workspace.workspaceId)
          } catch (error) {
            console.warn('workspace-tree-extended: add workspace failed', error)
            notify('notice.addFailed')
          }
        },
      }

      const openViewMenu = (event) => {
        const groupItems = [
          { type: 'label', key: 'group-label', label: t('groupBy.label') },
          {
            key: 'group-workspace',
            label: t('groupBy.workspace'),
            selected: view.groupBy === 'workspace',
            onSelect: () => { actions.setGroupBy('workspace') },
          },
          {
            key: 'group-workspace-tree',
            label: t('groupBy.workspaceTree'),
            selected: view.groupBy === 'workspace-tree',
            onSelect: () => { actions.setGroupBy('workspace-tree') },
          },
          {
            key: 'group-workspace-tree-extended',
            label: t('groupBy.workspaceTreeExtended'),
            selected: view.groupBy === 'workspace-tree-extended',
            onSelect: () => { actions.setGroupBy('workspace-tree-extended') },
          },
          {
            key: 'group-flat',
            label: t('groupBy.flat'),
            selected: view.groupBy === 'flat',
            onSelect: () => { actions.setGroupBy('flat') },
          },
          { type: 'separator', key: 'sep-order' },
          { type: 'label', key: 'order-label', label: t('orderBy.label') },
          {
            key: 'order-manual',
            label: t('orderBy.manual'),
            selected: view.orderBy === 'manual',
            onSelect: () => { actions.setOrderBy('manual') },
          },
          {
            key: 'order-updated',
            label: t('orderBy.updated'),
            selected: view.orderBy === 'updated',
            onSelect: () => { actions.setOrderBy('updated') },
          },
          { type: 'separator', key: 'sep-filter' },
          { type: 'label', key: 'filter-label', label: t('filterBy.label') },
          {
            key: 'filter-hide-archived',
            label: t('filter.hideArchived'),
            selected: view.archivedFilter === 'default',
            onSelect: () => { actions.setArchivedFilter('default') },
          },
          {
            key: 'filter-show-archived',
            label: t('filter.showArchived'),
            selected: view.archivedFilter === 'show',
            onSelect: () => { actions.setArchivedFilter('show') },
          },
          {
            key: 'filter-only-archived',
            label: t('filter.onlyArchived'),
            selected: view.archivedFilter === 'only',
            onSelect: () => { actions.setArchivedFilter('only') },
          },
        ]
        actions.openMenu(event, groupItems, t('viewOptions.label'))
      }

      const toggleSearch = () => {
        if (!wide) {
          setSearchOpen(true)
          expandSidebar()
          return
        }
        if (searchOpen) {
          setSearchOpen(false)
          setQuery('')
        } else {
          setSearchOpen(true)
        }
      }

      const clearSearch = () => {
        setQuery('')
        setSearchOpen(false)
      }

      const confirmDialog = async (value) => {
        if (dialog === null) return
        if (dialog.kind === 'rename-workspace') {
          const title = typeof value === 'string' ? value.trim() : ''
          if (title === '') return
          try {
            await api.renameWorkspace(dialog.id, title)
            setDialog(null)
          } catch (error) {
            console.warn('workspace-tree-extended: rename workspace failed', error)
            throw error
          }
          return
        }
        if (dialog.kind === 'delete-workspace') {
          try {
            await api.deleteWorkspace(dialog.id)
            setDialog(null)
          } catch (error) {
            console.warn('workspace-tree-extended: delete workspace failed', error)
            throw error
          }
          return
        }
        if (dialog.kind === 'rename-session') {
          const title = typeof value === 'string' ? value.trim() : ''
          if (title === '') return
          try {
            await api.renameSession(dialog.id, title)
            setDialog(null)
          } catch (error) {
            console.warn('workspace-tree-extended: rename session failed', error)
            throw error
          }
          return
        }
        if (dialog.kind === 'stop-archive') {
          try {
            await api.archiveSession(dialog.id, { stopActivity: true })
            setDialog(null)
            showArchivedToast(dialog.id)
          } catch (error) {
            console.warn('workspace-tree-extended: stop and archive failed', error)
            throw error
          }
        }
      }

      const showLoading = !listReady || !workspaceReady
      const searchActive = wide && normalizedQuery !== ''

      return (
        <div className={cx('wt-ext-root', !wide && 'wt-ext-rail')}>
          <style>{STYLES}</style>
          {wide ? (
            <div className={cx('wt-ext-header', searchOpen && 'wt-ext-header-search')}>
              {searchOpen ? (
                <div className="wt-ext-search-field wt-ext-search-inline">
                  <span className="wt-ext-search-leading" aria-hidden="true"><IconSearch size={11} /></span>
                  <input
                    ref={searchInputRef}
                    className="wt-ext-search-input"
                    type="text"
                    placeholder={t('search.placeholder')}
                    value={query}
                    maxLength={QUERY_MAX_LENGTH}
                    onChange={(event) => { setQuery(event.target.value.slice(0, QUERY_MAX_LENGTH)) }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault()
                        clearSearch()
                      } else if (event.key === 'Enter' && searchResults.length > 0) {
                        event.preventDefault()
                        actions.openSearchResult(searchResults[0])
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="wt-ext-search-clear"
                    aria-label={t('search.clear')}
                    title={t('search.clear')}
                    onClick={clearSearch}
                  >
                    <IconClose size={14} />
                  </button>
                </div>
              ) : (
                <>
                  <span className="wt-ext-section-label">
                    {view.groupBy === 'flat' ? t('section.sessions') : t('section.workspaces')}
                  </span>
                  <div className="wt-ext-actions">
                    <button
                      type="button"
                      className="wt-ext-icon-btn"
                      aria-label={t('search.aria')}
                      aria-expanded={searchOpen}
                      title={t('search.aria')}
                      onClick={toggleSearch}
                    >
                      <IconSearch size={14} />
                    </button>
                    <button
                      type="button"
                      className="wt-ext-icon-btn"
                      aria-label={t('viewOptions.label')}
                      aria-haspopup="menu"
                      title={t('viewOptions.label')}
                      onClick={openViewMenu}
                    >
                      <IconSliders size={16} />
                    </button>
                    <button
                      type="button"
                      className="wt-ext-icon-btn"
                      aria-label={t('workspace.add')}
                      title={t('workspace.add')}
                      onClick={() => { void actions.addWorkspace() }}
                    >
                      <IconPlus size={16} />
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="wt-ext-header">
              <div className="wt-ext-actions">
                <button
                  type="button"
                  className="wt-ext-icon-btn"
                  aria-label={t('search.aria')}
                  title={t('search.aria')}
                  onClick={toggleSearch}
                >
                  <IconSearch size={18} />
                </button>
                <button
                  type="button"
                  className="wt-ext-icon-btn"
                  aria-label={t('workspace.add')}
                  title={t('workspace.add')}
                  onClick={() => { void actions.addWorkspace() }}
                >
                  <IconPlus size={18} />
                </button>
              </div>
            </div>
          )}
          <div
            ref={wide ? bindScrollerRef : undefined}
            className="wt-ext-list-area"
            data-sidebar-list-area=""
          >
            {wide && (showLoading
              ? <div className="wt-ext-loading">{t('loading')}</div>
              : searchActive
                ? (
                  <SearchResults
                    results={searchResults}
                    loading={searchLoading}
                    hasMore={searchHasMore}
                    t={t}
                    actions={actions}
                    useSessionAccess={useSessionAccess}
                    currentId={currentId}
                  />
                )
                : view.groupBy === 'flat'
                  ? (
                    <FlatList
                      derived={{ ...derived, archivedFilter: view.archivedFilter }}
                      t={t}
                      actions={actions}
                      useSessionAccess={useSessionAccess}
                      currentId={currentId}
                    />
                  )
                  : (
                    <GroupedTree
                      derived={derived}
                      view={view}
                      workspaces={workspaces}
                      t={t}
                      actions={actions}
                      useSessionAccess={useSessionAccess}
                      useWorkspaceAccess={useWorkspaceAccess}
                      currentId={currentId}
                    />
                  ))}
          </div>
          {menu !== null && <Menu menu={menu} onClose={() => { setMenu(null) }} />}
          {dialog !== null && (
            <Dialog
              key={dialog.key}
              dialog={dialog}
              onCancel={() => { setDialog(null) }}
              onConfirm={confirmDialog}
              t={t}
            />
          )}
          {toast !== null && <Toast toast={toast} t={t} onDismiss={() => setToast(null)} />}
        </div>
      )
    }

    return Browser
  }

  return {
    inject: ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace', 'uiSession', 'uiSession.sessionStatus'],
    apply(ctx) {
      const api = createApi(ctx)
      const Browser = createUi(api)
      ctx.effect(
        () => ctx.locale.register(NS, { zh, en }),
        'workspace-tree-extended: dictionaries',
      )
      ctx.slots.inject('sidebar.workspaces', () => ctx.slots.register(
        {
          name: 'sidebar.workspaces',
          priority: -100,
          locale: NS,
        },
        Browser,
      ))
    },
  }
}
