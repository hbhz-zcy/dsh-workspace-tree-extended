import { createPlugin } from './plugin.jsx'

const PACKAGE_ID = 'dsh-workspace-tree-extended'

/** Register the browser half with the harness module table. */
export function install(loader) {
  loader.load({
    id: PACKAGE_ID,
    factory(require) {
      const React = require('react')
      let ReactDOM = null
      try {
        ReactDOM = require('react-dom')
      } catch {
        // Portals are optional; the fixed surfaces still render in place.
      }
      return createPlugin(React, ReactDOM)
    },
  })
}

if (typeof window !== 'undefined' && window.__ModuleLoader__) {
  install(window.__ModuleLoader__)
}
