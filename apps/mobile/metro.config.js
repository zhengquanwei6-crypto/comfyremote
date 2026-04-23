// Expo + pnpm workspace Metro config.
// Docs: https://docs.expo.dev/guides/monorepos/
//
// pnpm places every package in a unique folder under `.pnpm/` and uses
// symlinks to wire up the dependency graph. Metro historically didn't
// follow symlinks; RN 0.81 / Metro 0.82 added native support but it's
// still gated behind a flag. Without it, `require('expo-modules-core')`
// from inside `node_modules/expo/src/Expo.ts` can't resolve because the
// symlinked `expo` package lives at `.pnpm/expo@.../node_modules/expo`
// and the sibling `expo-modules-core` is itself a symlink.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Ensure Metro always uses apps/mobile as the project root for entry-file
// resolution — without this, export:embed may pick up the workspace root.
config.projectRoot = projectRoot;

// Watch the full workspace so symlinked packages (e.g. @comfyremote/shared)
// trigger a rebundle when their source changes.
config.watchFolders = [workspaceRoot];

// Resolve modules from both the app's own node_modules and the workspace
// root. pnpm keeps most deps in the package's own node_modules but also
// hoists a few to the workspace root.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// CRITICAL for pnpm: let Metro follow symlinks into the .pnpm store so
// transitive deps resolve correctly from nested `node_modules` folders.
config.resolver.unstable_enableSymlinks = true;
config.resolver.unstable_enablePackageExports = true;

// Keep hierarchical lookup ENABLED — under pnpm each package lives in
// `.pnpm/<pkg>@<ver>/node_modules/<pkg>`, and its peers sit in the same
// `node_modules` folder. Hierarchical lookup is what lets Metro climb
// from `.../<pkg>/src/file.ts` up to that shared `node_modules` to find
// them. Disabling it breaks every nested import in a pnpm install.
config.resolver.disableHierarchicalLookup = false;

module.exports = config;
