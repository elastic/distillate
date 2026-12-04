/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { isOpaque, scanCss } from './css_scan';

/** Naming scheme: `compact` assigns sequential identifiers by sorted key index, `readable` emits descriptive ones. */
export type StyleNameMode = 'compact' | 'readable';
/** Destination format for the CSS collection. */
export type StyleTarget = 'artifact' | 'stylesheet';

/** Context for resolving keys into final class or custom-property names. */
export interface StyleNameResolver {
  /** The naming mode used by this resolver. */
  readonly names: StyleNameMode;
  /** Resolves a handle key into a CSS class name. */
  className(key: string, readableName?: string): string;
  /** Resolves a variable key into a custom property name. */
  cssVar(key: string): `--${string}`;
  /** Resolves a variable key into a `var(...)` reference. */
  cssVarRef(key: string): `var(--${string})`;
}

/** Inputs for `distillery.createNameResolver`, which supplies the prefix. */
export interface StyleNameResolverOptions {
  /** Naming strategy (`compact` or `readable`). */
  names: StyleNameMode;
  /** Brand prefix for readable names (`<prefix>-<key>` / `--<prefix>-<key>`), e.g. `'aui'`. */
  prefix: string;
  /** Keys defining the compact class-name domain. */
  classKeys?: Iterable<string>;
  /** Keys defining the compact custom-property domain. */
  cssVarKeys?: Iterable<string>;
}

const compactAlphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const compactNameForIndex = (index: number): string => {
  if (!Number.isInteger(index) || index < 0) {
    throw new Error(`Compact name index must be a non-negative integer.`);
  }

  const base = compactAlphabet.length;
  let remaining = index;
  let length = 1;

  while (remaining >= base ** length) {
    remaining -= base ** length;
    length += 1;
  }

  let name = '';
  for (let position = length - 1; position >= 0; position -= 1) {
    const divisor = base ** position;
    const digit = Math.floor(remaining / divisor);
    name += compactAlphabet[digit] ?? '';
    remaining %= divisor;
  }

  return name;
};

/** Compact names are assigned from sorted keys so emission is deterministic. */
export const createCompactNameMap = (
  keys: Iterable<string>
): ReadonlyMap<string, string> => {
  const uniqueKeys = [...new Set(keys)].sort();
  return new Map(
    uniqueKeys.map((key, index) => [key, compactNameForIndex(index)])
  );
};

const readableClassName = (
  prefix: string,
  key: string,
  fallback?: string
): string => fallback ?? `${prefix}-${key.replaceAll('/', '-')}`;

/**
 * Readable custom-property name: `--${prefix}-${path}` with `/` joined on `-` and a leading `vars/` stripped.
 *
 * @param prefix Brand prefix (e.g. `'eui'`).
 * @param path Theme or contextual-var path (e.g. `'colors/ink'`, `'vars/chip/look/bg'`).
 */
export const cssVarName = (prefix: string, path: string): `--${string}` =>
  `--${prefix}-${path.replace(/^vars\//, '').replaceAll('/', '-')}`;

/**
 * Readable custom-property names in the code spans of `cssText`, in order. Strings, comments, and `url(...)` are skipped.
 *
 * @param isKnown Whether a candidate is a name to report; the longest known name at each position wins.
 */
export const readableVarNamesIn = (
  cssText: string,
  prefix: string,
  isKnown: (name: string) => boolean
): Array<{ readonly start: number; readonly name: string }> => {
  const marker = `--${prefix}-`;
  const found: Array<{ readonly start: number; readonly name: string }> = [];
  if (!cssText.includes(marker)) {
    return found;
  }
  for (const span of scanCss(cssText)) {
    if (isOpaque(span)) {
      continue;
    }
    const { text, start } = span;
    let index = text.indexOf(marker);
    while (index !== -1) {
      // `--x--eui-a` is another property that merely contains the marker.
      const name =
        index > 0 && isIdentChar(text.charCodeAt(index - 1))
          ? undefined
          : longestNameAt(text, index, marker.length, isKnown);
      if (name) {
        found.push({ start: start + index, name });
      }
      index = text.indexOf(marker, index + (name?.length ?? 1));
    }
  }
  return found;
};

// Matches a name only where the next character can't continue the identifier.
const longestNameAt = (
  text: string,
  start: number,
  markerLength: number,
  isKnown: (name: string) => boolean
): string | undefined => {
  const minEnd = start + markerLength;
  let end = minEnd;
  while (end < text.length && !isNameTerminator(text.charCodeAt(end))) {
    end += 1;
  }
  for (let cut = end; cut > minEnd; cut -= 1) {
    if (cut < text.length && isIdentChar(text.charCodeAt(cut))) {
      continue;
    }
    const name = text.slice(start, cut);
    if (isKnown(name)) {
      return name;
    }
  }
  return undefined;
};

const isIdentChar = (code: number): boolean =>
  code === 0x2d || // -
  code === 0x5f || // _
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a);

// Characters no theme or var path contains, which bound the name search.
const isNameTerminator = (code: number): boolean =>
  code <= 0x20 ||
  code === 0x22 || // "
  code === 0x27 || // '
  code === 0x28 || // (
  code === 0x29 || // )
  code === 0x2c || // ,
  code === 0x3b || // ;
  code === 0x7b || // {
  code === 0x7d; // }

const compactLookup = (
  map: ReadonlyMap<string, string>,
  key: string,
  kind: 'class' | 'CSS variable'
): string => {
  const name = map.get(key);
  if (!name) {
    throw new Error(`No compact ${kind} name registered for "${key}".`);
  }
  return name;
};

/** Maps semantic keys to readable (`<prefix>-<key>`) or compact (`a`, `b`, …) names. */
export const createStyleNameResolver = ({
  names,
  prefix,
  classKeys = [],
  cssVarKeys = [],
}: StyleNameResolverOptions): StyleNameResolver => {
  const classMap = createCompactNameMap(classKeys);
  const cssVarMap = createCompactNameMap(cssVarKeys);

  const cssVar = (key: string): `--${string}` => {
    if (names === 'readable') {
      return cssVarName(prefix, key);
    }
    return `--${compactLookup(cssVarMap, key, 'CSS variable')}`;
  };

  return {
    names,
    className: (key, fallback) => {
      if (names === 'readable') {
        return readableClassName(prefix, key, fallback);
      }
      return compactLookup(classMap, key, 'class');
    },
    cssVar,
    cssVarRef: (key) => `var(${cssVar(key)})`,
  };
};
