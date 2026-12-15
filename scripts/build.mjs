import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let esbuild
try {
  esbuild = require('esbuild')
} catch {
  const candidate = process.env.ESBUILD_PATH
  if (!candidate) {
    throw new Error('Run "npm install" first, or set ESBUILD_PATH to an esbuild package directory.')
  }
  esbuild = require(candidate)
}

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['src/client/index.js'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  outfile: 'lib/client.js',
  external: ['react', 'react-dom'],
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  logLevel: 'info',
})

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['src/index.js'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: 'lib/index.js',
  logLevel: 'info',
})
