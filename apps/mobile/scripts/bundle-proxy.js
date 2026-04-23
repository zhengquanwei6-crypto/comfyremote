#!/usr/bin/env node
/**
 * bundle-proxy.js
 *
 * Thin wrapper around the real `@expo/cli export:embed` that fixes the
 * --entry-file path for pnpm monorepo builds.  Gradle's React Native
 * plugin passes a relative entry file (e.g. "index.ts") which Metro
 * resolves from the workspace root instead of apps/mobile.  This wrapper
 * rewrites --entry-file to an absolute path before delegating to the
 * real Expo CLI, preserving Metro's full asset pipeline (fonts, images).
 */
const { execFileSync } = require('child_process');
const path = require('path');

const mobileRoot = path.resolve(__dirname, '..');
const realCli = require.resolve('@expo/cli', {
  paths: [require.resolve('expo/package.json')],
});

// Rewrite --entry-file to absolute path so Metro resolves from apps/mobile
const args = process.argv.slice(2).map((arg, i, arr) => {
  if (i > 0 && arr[i - 1] === '--entry-file' && !path.isAbsolute(arg)) {
    const abs = path.resolve(mobileRoot, arg);
    console.log('[bundle-proxy] Rewriting --entry-file →', abs);
    return abs;
  }
  return arg;
});

console.log('[bundle-proxy] Delegating to real Expo CLI:', realCli);
console.log('[bundle-proxy] CWD:', mobileRoot);

try {
  execFileSync(process.execPath, [realCli, ...args], {
    cwd: mobileRoot,
    stdio: 'inherit',
    env: { ...process.env, FORCE_COLOR: '0' },
  });
} catch (e) {
  process.exit(e.status || 1);
}
