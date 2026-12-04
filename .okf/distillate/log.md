# Directory Update Log

## 2026-12-04

- **Update**: `renderStyles({ themeValueOverrides })` throws on a value that could end its declaration, its block, or an enclosing `<style>` (`<`, a line break, `{ } ;`, comments, an unclosed string or `url(`, unbalanced parentheses, a stray backslash). A theme or shared var named in plain text (`var(--eui-colors-ink)`) is collected like an interpolated token, so artifacts declare it and compact names it. `lightDark` accepts named colors and `var()`. Emission order compares names under a pinned `en` locale. Module registration checks readable names incrementally instead of rescanning every module, and `injectGlobal` rejects more than 1000 rules, as nested `css` blocks already do.

## 2026-11-02

- **Update**: `css` and `injectGlobal` templates treat a backslash escape outside a string as data, so `\{`, `\"` and similar in a selector no longer trip the unbalanced-template check. The structure scan now walks the shared `scanCss` spans; comments, strings, `url(...)`, and escapes are opaque in every pass.
- **Update**: Renamed the license workflow to `.github/workflows/dependency-licenses.yml` and allowed the verified `elastic-renovate-prod[bot]` PR author alongside Dependabot, still restricted to same-repository heads. Read-only generation, report-only writes, stale-head leases, and CI dispatch after a report commit are unchanged. `.github/post-release.md` documents the separate required-check setting; existing approval requirements are unchanged.

## 2026-11-01

- **Update**: Breaking export trim on the root entry. Removed `combineClassNames` (deprecated in favor of `resolveClassNames` after v0.2.0, so the deprecation never shipped), `createStyleNameResolver` (collectors create resolvers; `StyleNameResolverOptions` stays because `distillery.createNameResolver` takes it), and the `isContextualCssVar` / `isContextualCssVarName` guards. `StyleRegistry` is a type-only export; `distillery.registry` is the instance. `isCssToken` / `isScaleToken` stay for walking a derived token tree.
- **Update**: Emotion content hashes tag theme tokens, contextual vars, and local var refs by emitted custom-property name as well as path, so two `css` or `injectGlobal` templates that differ only in a var's name no longer share one class. The hash-collision tripwire now runs before the wrapper cache and registry checks, so it can fire. `useRulesWhenDepsMet` collects `auto` rules only; `auto: false` rules still require `collector.use(rule)`.

## 2026-10-30

- **Update**: Revised stylesheet tree-shaking guidance at the publishing boundary instead of adding explicit-module collector options. `stylesheetCollector(names?, { warn }?)` remains unchanged. Style-owning libraries must mark actual published registration files as side-effectful and load their complete inventory through a library-owned stylesheet entry; a side-effect-only inventory barrel needs its own exemption too. Bundling regressions cover `"sideEffects": false`, incomplete exemptions, direct and barrel imports, readable/compact output, and preserved artifact CSS pruning.
- **Update**: `distillery.contextualVar(path)` builds a shared var named `cssVarName(prefix, path)` and throws for a path not in `sharedVars`. `createDistillery({ warn })` is the default sink for `dev` warnings, inherited by collectors. Under `dev`, `createStyleModule` warns when a hand-built `contextualVar` for a declared path uses another custom-property name, which would never compact.
- **Update**: `scaleToken(value, cq?)` / `cq(value, cq?)`: the container-relative argument defaults to `value`. `resolveClassNames(context, ...handles)` resolves through `context.resolveClassName` or falls back to readable names when `context` is `null` / `undefined`; `combineClassNames` is deprecated in its favor, and `ClassNameContext` names the context shape. `themeValueOverrides` JSDoc and the React-renderer and compact-artifact guides point fixed-scheme targets at `renderStyles({ scheme })`.
- **Update**: `StylesCollector.useHandles` and `liveCollection.resolveClassName` accept a bare `{ key }` (`StyleHandleRef`), resolved through `StyleRegistry.handle(key)`; an unregistered key throws. `distillery.owns(handle)` reports whether a handle belongs to the distillery, by identity for a full handle and by key for a bare one, so adapters no longer derive it from `registry.module`.

## 2026-10-23

- **Update**: `.github/workflows/dependency-licenses.yml` (originally named `dependabot-licenses.yml`) regenerates and commits license reports on Dependabot dependency PRs, then dispatches `ci.yml` for the updated branch. Generation runs with read-only access, and the write job commits only the two reports with a lease on the original PR head.
- **Update**: Snapshots under `next`. Each push to `main` that changes a published file or build input runs a Snapshot job in `release.yml`, where trusted publishing is bound, and `scripts/publish_snapshot.js` publishes `@elastic/distillate` at `<release + 1 patch>-main.<time>.g<sha>` under the `next` dist-tag, with no tag or commit. `.github/post-release.md`, the installation docs, README, and the public contract describe it.
- **Update**: `renderStyles` builds its readable-name lookup once per call and rewrites `--<prefix>-…` names in one pass per CSS span, instead of building a `RegExp` per theme token per span (#41). `StylesCollector` caches its finalized theme and var deps until the collection changes. Output is unchanged; `src/runtime.test.ts` pins compact substitution and the cache.

## 2026-09-29

- **Update**: `.releaserc.json` adds a `breakingHeaderPattern` to the angular preset's parser options, so a `feat!:` or `fix(scope)!:` header drives a major release and lands under breaking changes in the notes without a `BREAKING CHANGE` footer. `scripts/releaserc.test.js` runs the config through the upstream analyzer and notes generator.

## 2026-09-25

- **Update**: `useHandles` no longer narrows a media block that `use(module)` or `useAllEntries` already collected. It adds newly live inner rules and keeps the rest, so `auto: false` rules and rules with unmet deps survive a later handle. Regression tests cover `use(module)`, `stylesheetCollector`, and change notification.
- **Update**: `distillery.liveCollection({ sink?, render?, warn? })` collects a readable stylesheet during one live render (#22). `StylesCollector.subscribe` notifies once per outermost mutation that grows the collection, including auto rules and theme vars; the live collection invalidates its sink from it. `createDomSink` takes `parent` (e.g. a `ShadowRoot`) and, with `StyleSink` and its DOM types, is now also exported from the root entry. The React guide covers the shadow-root case.

## 2026-09-18

- **Update**: `renderStyles({ scheme })` emits one scheme's literals instead of `light-dark(...)`. It applies to every var-block, so it composes with `{ flatten }` and `{ alternates }`. `themeValueOverrides` still wins. New tests pin a diff that collapses to the primary value under `scheme`.
- **Update**: First `main` release is `0.1.0` via `scripts/run_semantic_release.js` (patches semantic-release `FIRST_RELEASE`, which is both the first tag and `main`'s allowed range). Development toolchain is Node 24 (`.nvmrc`); published `engines.node` stays `>=20`.
- **Update**: A release no longer commits to `main`. `package.json` is pinned to `0.0.0-development`, `CHANGELOG.md` points at GitHub Releases, and `@semantic-release/git` and `@semantic-release/changelog` are gone. `release.yml` only tags, publishes to npm, and creates the release.

## 2026-09-17

- **Update**: Empty declaration blocks no longer emit. Compact collectors also drop empty untargeted handles from collection and `useHandles`. No-op warnings require `createDistillery({ dev: true })` (`dev` defaults to `false`). `{ warn }` on a collector overrides the sink.

## 2026-09-16

- **Update**: `resolveThemeValues` / `distillery.resolveValues` expose a nested literal-value tree (`ValuesOf<T>`) for non-CSS surfaces. `mapDomain` is the collector-free mapping primitive behind `variants()`. New playbook [Read theme values](playbooks/read-theme-values.md). `pnpm okf:check` re-run after index.
- **Update**: Theme vocabulary is now `variations` (declared diffs), `flatten` / `alternates` (render selection). `themes`, render-time `theme`, media-wrapper `tokens`, `ThemeDeclaration`, and `ResolvedThemeLayer` are gone. `ScaleToken` leaves still cannot vary. `pnpm okf:check` re-run after index.
## 2026-09-15

- **Update**: `CONTRIBUTING.md` and `SUPPORT.md` document Elastic-maintained, best-effort contributions and no product SLA.
- **Update**: `reference/public-contract.md` now records the package contract for the supported `npm install @elastic/distillate` path from `registry.npmjs.org`.

## 2026-09-12

- **Update**: `concepts/single-copy.md` gained a "Dual-package hazard" section and a `package` source, covering the new parallel CommonJS build (`dist/cjs`, `require`/`main` export conditions) alongside the existing ESM (`import`) build. `pnpm okf:check` re-run and passing.

## 2026-09-11

- **Creation**: Initial Distillate OKF v0.2 bundle covering concepts, entry points, playbooks, and reference.
