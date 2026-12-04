/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import type { DistilleryEnvironment } from '../environment';
import { cssVarName } from '../names';

import { declarationsOf, rulesOf } from './entries';
import type {
  ContextualVarPath,
  CssVarPath,
  Declarations,
  StyleHandle,
  StyleRegistrySnapshot,
  StylesModule,
} from './types';

/**
 * Registered style modules for one distillery. Throws on duplicate module names or colliding readable class/var names.
 */
export class StyleRegistry {
  private readonly modulesByName = new Map<string, StylesModule>();
  private targetedKeys: Set<string> | undefined;
  private handlesByKey: Map<string, StyleHandle> | undefined;
  private sortedModules: readonly StylesModule[] | undefined;
  private readonly classOwners = new Map<string, string>();
  private readonly localVarOwners = new Map<string, ReadableLocalVarOwner>();

  constructor(
    private readonly prefix: string,
    private readonly reservedVarOwners: ReadonlyMap<string, string> = new Map(),
    private readonly sharedVarPaths: ReadonlySet<string> = new Set()
  ) {}

  /**
   * Adds `module` to this registry.
   *
   * @throws If another module already uses this name, or if a readable class or CSS-variable name collides (including `themeVars` and `sharedVars`).
   */
  registerModule(module: StylesModule): void {
    const existing = this.modulesByName.get(module.name);
    if (existing === module) {
      return;
    }
    if (existing) {
      throw new Error(`Style module "${module.name}" is already registered.`);
    }
    this.claimReadableNames(module);
    this.modulesByName.set(module.name, module);
    this.targetedKeys = undefined;
    this.handlesByKey = undefined;
    this.sortedModules = undefined;
  }

  /** Checks `module`'s names against those already claimed, then records them. Records nothing when it throws. */
  private claimReadableNames(module: StylesModule): void {
    const classes = new Map<string, string>();
    for (const handle of module.handleList) {
      const { readableName } = handle;
      const prior =
        this.classOwners.get(readableName) ?? classes.get(readableName);
      if (prior) {
        throw new Error(
          `Readable class name "${readableName}" collides between ${prior} and module "${module.name}" handle "${handle.localName}".`
        );
      }
      classes.set(
        readableName,
        `module "${module.name}" handle "${handle.localName}"`
      );
    }
    const vars = new Map<string, ReadableLocalVarOwner>();
    for (const path of localVarPathsOf(module, this.sharedVarPaths)) {
      const name = cssVarName(this.prefix, path);
      const owner = `module "${module.name}" var "${path}"`;
      const reserved = this.reservedVarOwners.get(name);
      if (reserved) {
        throw new Error(
          `Readable CSS variable "${name}" collides between ${reserved} and ${owner}.`
        );
      }
      const prior = this.localVarOwners.get(name) ?? vars.get(name);
      if (prior && prior.path !== path) {
        throw new Error(
          `Readable CSS variable "${name}" collides between ${prior.owner} and ${owner}.`
        );
      }
      vars.set(name, { path, owner });
    }
    classes.forEach((owner, name) => this.classOwners.set(name, owner));
    vars.forEach((claim, name) => this.localVarOwners.set(name, claim));
  }

  /** Looks up a registered handle by its `key` (`<module>/<localName>`). */
  handle(key: string): StyleHandle | undefined {
    this.handlesByKey ??= new Map(
      this.modules.flatMap((module) =>
        module.handleList.map((handle) => [handle.key, handle] as const)
      )
    );
    return this.handlesByKey.get(key);
  }

  /**
   * True when some rule, or some inner rule of an `@media` / `@container` block, reads `key` in its selector.
   *
   * A nested `&` rule records its owning handle through `trackRuleDeps`, so a handle with an empty self block but real nested rules is targeted. A rule-less nested block targets nothing.
   */
  targetsHandle(key: string): boolean {
    return this.targetedHandleKeys().has(key);
  }

  private targetedHandleKeys(): Set<string> {
    if (this.targetedKeys) {
      return this.targetedKeys;
    }
    const keys = new Set<string>();
    for (const module of this.modulesByName.values()) {
      for (const entry of module.entries) {
        for (const rule of rulesOf(entry)) {
          rule.dependsOn.forEach((dep) => keys.add(dep));
        }
      }
    }
    this.targetedKeys = keys;
    return keys;
  }

  /** Registered modules, sorted by name. */
  get modules(): readonly StylesModule[] {
    this.sortedModules ??= [...this.modulesByName.values()].sort((a, b) =>
      a.name.localeCompare(b.name, 'en')
    );
    return this.sortedModules;
  }

  /** Looks up a module by the name passed to `createStyleModule`. */
  module(name: string): StylesModule | undefined {
    return this.modulesByName.get(name);
  }

  /** Handle keys across all modules. Compact-name domain for a full stylesheet. */
  get classKeys(): readonly string[] {
    return this.modules.flatMap((module) =>
      module.handleList.map((handle) => handle.key)
    );
  }

  /** Theme and contextual-var keys across all modules. */
  get cssVarKeys(): readonly CssVarPath[] {
    const keys = new Set<CssVarPath>();
    for (const module of this.modules) {
      module.themeDeps.forEach((path) => keys.add(path));
      module.varDeps.forEach((path) => keys.add(path));
    }
    return [...keys].sort();
  }

  /**
   * Frozen class and CSS-var keys for a {@link StyleNameResolver}.
   *
   * @param options Overrides the registry-wide key sets when compact-naming a subset.
   */
  freeze(
    options: {
      /** Compact class-name domain override. */
      classKeys?: Iterable<string>;
      /** Compact CSS-var domain override. */
      cssVarKeys?: Iterable<CssVarPath>;
    } = {}
  ): StyleRegistrySnapshot {
    return Object.freeze({
      classKeys: Object.freeze(
        sortedUnique(options.classKeys ?? this.classKeys)
      ),
      cssVarKeys: Object.freeze(
        sortedUnique(options.cssVarKeys ?? this.cssVarKeys)
      ),
    });
  }
}

const sortedUnique = <TValue extends string>(
  values: Iterable<TValue>
): readonly TValue[] => [...new Set(values)].sort();

const claimReadableVar = (
  owners: Map<string, string>,
  name: string,
  owner: string
): void => {
  const prior = owners.get(name);
  if (prior) {
    throw new Error(
      `Readable CSS variable "${name}" collides between ${prior} and ${owner}.`
    );
  }
  owners.set(name, owner);
};

/** Claimed readable custom-property name and the owner that registered it. */
interface ReadableLocalVarOwner {
  /** Canonical variable path. */
  readonly path: ContextualVarPath;
  /** Human-readable owner used in collision errors. */
  readonly owner: string;
}

/** Readable custom-property names already claimed by `themeVars` / `sharedVars`. */
export const readableVarOwnersFromEnvironment = (
  environment: Pick<
    DistilleryEnvironment,
    'prefix' | 'themeVars' | 'sharedVars'
  >
): ReadonlyMap<string, string> => {
  const owners = new Map<string, string>();
  const { prefix } = environment;
  for (const path of Object.keys(environment.themeVars)) {
    claimReadableVar(owners, cssVarName(prefix, path), `theme var "${path}"`);
  }
  for (const path of environment.sharedVars ?? []) {
    claimReadableVar(owners, cssVarName(prefix, path), `shared var "${path}"`);
  }
  return owners;
};

// `deps.vars` includes shared vars the module only references; counting those would make two referencing modules collide.
const localVarPathsOf = (
  module: StylesModule,
  sharedVarPaths: ReadonlySet<string>
): readonly ContextualVarPath[] => {
  const paths = new Set<ContextualVarPath>();
  const addFrom = (declarations: Declarations): void => {
    declarations.deps.vars.forEach((path) => {
      if (!sharedVarPaths.has(path)) {
        paths.add(path);
      }
    });
    for (const group of declarations.deps.defaults) {
      for (const item of group.keys) {
        paths.add(item.path);
      }
    }
  };
  for (const entry of module.entries) {
    declarationsOf(entry).forEach(addFrom);
  }
  return [...paths];
};
