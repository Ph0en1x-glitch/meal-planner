// Metro config for the npm-workspaces monorepo.
// - watchFolders: the repo root, so `@meal-planner/core` (packages/core, TS sources) is bundled.
// - nodeModulesPaths: this app's node_modules first, then the hoisted root node_modules.
// - resolveRequest: core is ESM TypeScript; if it ever uses `.js`-suffixed relative imports
//   (`./planner.js`), map them to the `.ts` source.
const path = require("path");
const fs = require("fs");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

config.watchFolders = [...new Set([...(config.watchFolders ?? []), monorepoRoot])];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(monorepoRoot, "node_modules"),
];

const corePackageDir = path.resolve(monorepoRoot, "packages/core");
const upstreamResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName.startsWith(".") &&
    moduleName.endsWith(".js") &&
    context.originModulePath.startsWith(corePackageDir + path.sep)
  ) {
    const candidate = path.resolve(path.dirname(context.originModulePath), moduleName.replace(/\.js$/, ".ts"));
    if (fs.existsSync(candidate)) return { type: "sourceFile", filePath: candidate };
  }
  return (upstreamResolve ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
