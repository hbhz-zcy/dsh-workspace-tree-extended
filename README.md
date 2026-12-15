# dsh-workspace-tree-extended

Adds **Workspace Tree (extended)** / **按工作区树（扩展）** to the sidebar's
**View options → Group by** menu.

## Install

```sh
dsh plugin add dsh-workspace-tree-extended
```

The browser starts in the normal **Workspace Tree** mode, so the new option is
opt-in and the built-in grouping modes remain the default experience.

The mode derives a virtual directory tree from every registered Workspace path
and places all of them under one synthetic root folder. Intermediate directories
that are not registered Workspaces become virtual folder rows; single-child
chains of those structural folders are compressed into one path-labelled node
(for example `C:/Users/computer`). Real Workspace rows keep their original
names and are never merged into a virtual label. Structural folder labels are
rendered with a lighter opacity and never receive the current-Workspace accent
color. Sessions stay on their Workspace row. Sessions that belong to no
Workspace remain in the separate **Ungrouped** group.

The option coexists with:

- **Order by**: Manual and Last updated. Manual Session dragging updates the
  complete browser-local order, including hidden archived members.
- **Filter sessions**: Hide archived, All conversations, and Archived only.
  Archived-only pruning promotes surviving child Workspaces when a parent has no
  archived Session.
- Long Workspace lists start with five visible Sessions and a **Show more**
  control, matching the built-in watermark behavior.
- Workspace and Session actions: new Session, rename, delete Workspace, archive
  all, pin/unpin, archive/unarchive, fork, copy ID, and Workspace/Session drag
  reordering. Workspace drag reordering is available in the two non-extended
  grouped modes; in the extended tree, Sessions still drag-reorder within their
  Workspace and Workspace rows keep the Host registry order.
- Right-click and hover actions, Mark read/unread, archive success feedback with
  Undo and the archived-session filter, and stop-and-archive confirmation with
  the running work that must stop.

The plugin shadows the built-in `sidebar.workspaces` slot with a lower priority
instead of replacing its data or calling its private store. Reloading or
disabling the plugin immediately restores the built-in sidebar. All derived
state is pure over the current Workspace and Session snapshots, so archiving,
deleting, restoring, reconnecting, or removing a Workspace while the view is
open does not leave stale rows or throw.

The extended tree mode derives paths only for layout. It does not scan the
filesystem, resolve symlinks, change Session working directories, or alter
Workspace membership.

## Implementation boundary

The built-in **View options** menu has no extension slot, so the grouping option
is contributed by shadowing the `sidebar.workspaces` registration at a lower
priority. This means the plugin supplies its own browser chrome for all groups.
The other grouping modes keep their normal grouping, ordering, archive-filter,
search, drag, and action behavior, and disabling the plugin restores the
built-in browser immediately. Built-in client modules are not imported; React is
the only runtime external. Third-party contributions that rely on the built-in
Session row extension slots or its hover cards are not rendered by this shadow
surface.

## Development

```sh
npm install
npm test
npm run build
```

`ESBUILD_PATH` may point at an existing esbuild package directory instead of
running `npm install`.
