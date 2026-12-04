/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the Elastic License
 * 2.0; you may not use this file except in compliance with the Elastic License
 * 2.0.
 */

import { describe, expect, it, vi } from 'vitest';

import type { StylesCollectorOptions } from './collector';
import { createDomSink, type StyleElementLike } from './dom_sink';
import { createEmotion } from './emotion';
import { createDistillery } from './engine';
import type { DistilleryOptions } from './environment';
import {
  container,
  type CssValue,
  media,
  resolveClassNames,
  rule,
  variants,
} from './styles';
import { lightDark } from './tokens';
import { contextualVar, cq } from './tokens';

// Fixture environment deliberately styled after a foreign component library
// (`eui`, not `aui`) to prove the engine carries no brand assumptions.
const fixtureTheme = {
  colors: {
    ink: lightDark('#111', '#eee'),
    accent: lightDark('#06c', '#8cf'),
    surface: lightDark('#fff', '#000'),
  },
  gap: cq('8px', '2cqi'),
};

const createFixtureDistillery = (
  options: Pick<DistilleryOptions, 'dev' | 'warn'> = {}
) =>
  createDistillery({
    prefix: 'eui',
    themeScope: '.eui-view',
    theme: fixtureTheme,
    ...options,
  });

describe('createDistillery with a foreign environment', () => {
  it('tree-shakes artifact CSS and scopes theme vars to the environment', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('demo', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
      `,
      accent: t.css`
        color: ${t.tokens.colors.accent};
      `,
    }));

    const collector = distillery.artifactCollector('compact');
    collector.use(demo.handles.root);
    const resolver = collector.createResolver();

    expect(resolver.className(demo.handles.root.key)).toBe('a');
    expect(distillery.renderStyles(collector, resolver)).toBe(
      '.eui-view{--a:light-dark(#111,#eee)}.a{color:var(--a)}'
    );
  });

  it('emits readable output using the environment prefix and scope', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('panel', (t) => ({
      root: t.css`
        padding: ${t.tokens.gap};
        background: ${t.tokens.colors.surface};
      `,
    }));

    const css = distillery.renderStyles(distillery.stylesheetCollector());

    expect(css).toContain(
      '.eui-view{--eui-colors-surface:light-dark(#fff,#000)}'
    );
    expect(css).toContain(
      '.panel-root{padding:8px;background:var(--eui-colors-surface)}'
    );
    expect(css).not.toContain('aui');
  });

  it('snapshots registered stylesheet modules including variants and theme deps', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('panel', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
      `,
      look: variants(
        ['accent'],
        () => t.css`
          color: ${t.tokens.colors.accent};
        `
      ),
    }));
    const collector = distillery.stylesheetCollector();
    distillery.createStyleModule('later', (t) => ({
      root: t.css`
        background: ${t.tokens.colors.surface};
      `,
    }));
    const css = distillery.renderStyles(collector);

    expect(css).toContain('.panel-root{color:var(--eui-colors-ink)}');
    expect(css).toContain('.panel-look-accent{color:var(--eui-colors-accent)}');
    expect(css).toContain('--eui-colors-ink:light-dark(#111,#eee)');
    expect(css).toContain('--eui-colors-accent:light-dark(#06c,#8cf)');
    expect(css).not.toContain('later');
    expect(css).not.toContain('--eui-colors-surface');
    expect(distillery.renderStyles(distillery.stylesheetCollector())).toContain(
      '.later-root'
    );
  });

  it('supports stylesheet naming and warning options', () => {
    const distillery = createFixtureDistillery({ dev: true });
    distillery.createStyleModule('panel', (t) => ({
      empty: t.css``,
      root: t.css`
        color: red;
      `,
    }));
    const warnings: string[] = [];
    const warn = (message: string) => warnings.push(message);
    const compact = distillery.stylesheetCollector('compact', {
      warn,
    });

    expect(distillery.renderStyles(compact)).toBe('.a{color:red}');
    expect(warnings).toHaveLength(1);
    expect(
      distillery.renderStyles(
        distillery.stylesheetCollector(undefined, { warn })
      )
    ).toBe('.panel-root{color:red}');
    expect(warnings).toHaveLength(1);
  });

  it('keeps custom-property names literal inside strings and URLs', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('literal', (t) => ({
      root: t.css`
        content: "--eui-colors-ink";
        background-image: url(/--eui-colors-ink.svg);
        color: ${t.tokens.colors.ink};
      `,
      label: t.css`
        content: "--eui-colors-ink";
      `,
    }));

    const withThemeDep = distillery.artifactCollector('compact');
    withThemeDep.useHandles([demo.handles.root]);
    expect(distillery.renderStyles(withThemeDep)).toBe(
      '.eui-view{--a:light-dark(#111,#eee)}.a{content:"--eui-colors-ink";background-image:url(/--eui-colors-ink.svg);color:var(--a)}'
    );

    const withoutThemeDep = distillery.artifactCollector('compact');
    withoutThemeDep.useHandles([demo.handles.label]);
    expect(distillery.renderStyles(withoutThemeDep)).toBe(
      '.a{content:"--eui-colors-ink"}'
    );
  });

  it('emits a theme declaration for a useThemeVar-only path', () => {
    const distillery = createFixtureDistillery();
    const collector = distillery.artifactCollector('readable');
    collector.useThemeVar('colors/ink');

    expect(distillery.renderStyles(collector)).toBe(
      '.eui-view{--eui-colors-ink:light-dark(#111,#eee)}'
    );
  });

  it('emits a theme declaration for a token referenced only outside collected CSS', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('panel', (t) => ({
      root: t.css`
        padding: ${t.tokens.gap};
      `,
    }));
    const collector = distillery.artifactCollector('readable');
    collector.use(demo.handles.root);
    collector.useThemeVar('colors/ink');

    expect(distillery.renderStyles(collector)).toBe(
      '.eui-view{--eui-colors-ink:light-dark(#111,#eee)}.panel-root{padding:8px}'
    );
  });

  it('emits a themeValueOverrides value for an otherwise-unreferenced path', () => {
    const distillery = createFixtureDistillery();
    const collector = distillery.artifactCollector('readable');
    collector.useThemeVar('colors/ink');

    expect(
      distillery.renderStyles(collector, undefined, {
        themeValueOverrides: { 'colors/ink': '#000' },
      })
    ).toBe('.eui-view{--eui-colors-ink:#000}');
  });

  it('merges later themeValueOverrides over earlier ones', () => {
    const distillery = createFixtureDistillery();
    const collector = distillery.artifactCollector('readable');
    collector.useThemeVar('colors/accent');
    collector.useThemeVar('colors/ink');
    const profile = {
      'colors/ink': '#111',
      'colors/accent': '#06c',
    };
    const palette = { 'colors/ink': '#000' };

    expect(
      distillery.renderStyles(collector, undefined, {
        themeValueOverrides: { ...profile, ...palette },
      })
    ).toBe('.eui-view{--eui-colors-accent:#06c;--eui-colors-ink:#000}');
  });

  it.each([
    'red;}body{display:none',
    'red}',
    'red;',
    'url(x',
    '"open',
    'red /* c */',
    'red\\',
    ')',
    'red</style><script>alert(1)</script>',
    '"</style><img src=x onerror=alert(1)>"',
    '"x\r;}body{display:none}"',
    '"x\n;}body{display:none}"',
    '"x\f;}body{display:none}"',
  ])('rejects the unsafe themeValueOverrides value %j', (value) => {
    const distillery = createFixtureDistillery();
    const collector = distillery.artifactCollector('readable');
    collector.useThemeVar('colors/ink');

    expect(() =>
      distillery.renderStyles(collector, undefined, {
        themeValueOverrides: { 'colors/ink': value },
      })
    ).toThrow(/not a safe CSS value/);
  });

  it.each([
    'rgb(0 0 0 / 50%)',
    'light-dark(#111,#eee)',
    '"Helvetica Neue",sans-serif',
    'calc(1px + (2px * 3))',
    'url(data:image/png;base64,AAAA)',
  ])('accepts the themeValueOverrides value %j', (value) => {
    const distillery = createFixtureDistillery();
    const collector = distillery.artifactCollector('readable');
    collector.useThemeVar('colors/ink');

    expect(
      distillery.renderStyles(collector, undefined, {
        themeValueOverrides: { 'colors/ink': value },
      })
    ).toContain(`--eui-colors-ink:${value}`);
  });

  it('collects a theme var named in plain text, outside strings', () => {
    const distillery = createFixtureDistillery();
    const card = createEmotion(distillery).css`
      color: var(--eui-colors-ink);
      content: "var(--eui-colors-accent)";
    `;
    const readable = distillery.artifactCollector('readable');
    readable.useHandles([card]);
    expect(distillery.renderStyles(readable)).toContain(
      '.eui-view{--eui-colors-ink:light-dark(#111,#eee)}'
    );

    const compact = distillery.artifactCollector('compact');
    compact.useHandles([card]);
    expect(distillery.renderStyles(compact)).toBe(
      '.eui-view{--a:light-dark(#111,#eee)}.a{color:var(--a);content:"var(--eui-colors-accent)"}'
    );
  });

  it('leaves a property that only contains a readable name', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('tail', ({ css, tokens }) => ({
      root: css`
        color: ${tokens.colors.ink};
        --x--eui-colors-ink: 1px;
      `,
    }));
    const collector = distillery.artifactCollector('compact');
    collector.useHandles([demo.handles.root]);
    expect(distillery.renderStyles(collector)).toContain(
      '.a{color:var(--a);--x--eui-colors-ink:1px}'
    );
  });

  it('auto-collects rules whose selector dependencies are all collected', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('hoverable', (t) => ({
      button: t.css`
        color: ${t.tokens.colors.ink};
      `,
      other: t.css`
        color: ${t.tokens.colors.accent};
      `,
      hover: rule(
        (h) => `${h.button}:hover`,
        t.decls`
          color: ${t.tokens.colors.accent};
        `
      ),
      pairOnly: rule(
        (h) => `${h.button} + ${h.other}`,
        t.decls`
          margin-left: ${t.tokens.gap};
        `
      ),
    }));

    const collector = distillery.artifactCollector('readable');
    collector.useHandles([demo.handles.button]);
    const css = distillery.renderStyles(collector);

    expect(css).toContain('.hoverable-button:hover');
    // Strict-deps semantics: `pairOnly` also reads `other`, which was never
    // collected, so the rule must stay out of the emitted CSS.
    expect(css).not.toContain('+');
  });

  it('keeps variant entries out of always-on collection but reachable explicitly', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('toned', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
      `,
      tone: variants(
        ['calm', 'loud'] as const,
        (tone) =>
          t.css`
          outline-color: ${tone === 'calm' ? t.tokens.colors.surface : t.tokens.colors.accent};
        `
      ),
    }));

    const collector = distillery.artifactCollector('readable');
    collector.use(demo);
    const withoutVariants = distillery.renderStyles(collector);
    expect(withoutVariants).not.toContain('toned-tone');

    collector.useHandles([demo.handles.tone.loud]);
    const withVariant = distillery.renderStyles(collector);
    expect(withVariant).toContain('.toned-tone-loud');
    expect(withVariant).not.toContain('toned-tone-calm');
  });

  it('includes only the live rules of a partially-collected media block', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('responsive', (t) => ({
      first: t.css`
        color: ${t.tokens.colors.ink};
      `,
      second: t.css`
        color: ${t.tokens.colors.accent};
      `,
      compact: media('(max-width: 400px)', [
        rule(
          (h) => `${h.first}`,
          t.decls`
            display: none;
          `
        ),
        rule(
          (h) => `${h.second}`,
          t.decls`
            display: block;
          `
        ),
      ]),
    }));

    const collector = distillery.artifactCollector('readable');
    collector.useHandles([demo.handles.first]);
    const css = distillery.renderStyles(collector);

    expect(css).toContain(
      '@media (max-width:400px){.responsive-first{display:none}}'
    );
    expect(css).not.toContain('responsive-second');
  });

  it('keeps manually collected media rules inside their at-rule', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('manualResponsive', (t) => ({
      root: t.css`
        color: red;
      `,
      compact: media('(max-width: 400px)', [
        rule(
          (h) => `${h.root}`,
          t.decls`
            color: blue;
          `
        ),
      ]),
    }));

    const collector = distillery.artifactCollector('readable');
    collector.use(demo.handles.root);
    collector.use(demo.handles.compact);

    expect(distillery.renderStyles(collector)).toBe(
      '.manualResponsive-root{color:red}@media (max-width:400px){.manualResponsive-root{color:blue}}'
    );
  });

  describe('media rules collected before a handle activates the block', () => {
    const createModule = () => {
      const distillery = createFixtureDistillery();
      const box = distillery.createStyleModule('box', (t) => ({
        root: t.css`
          color: red;
        `,
        other: t.css`
          color: green;
        `,
        compact: media('(max-width: 400px)', [
          rule(
            (h) => `${h.root}`,
            t.decls`
              color: blue;
            `
          ),
          rule(
            (h) => `${h.root}:focus`,
            t.decls`
              outline: none;
            `,
            { auto: false }
          ),
          rule(
            (h) => `${h.root} + ${h.other}`,
            t.decls`
              margin: 0;
            `
          ),
        ]),
      }));
      return { distillery, box };
    };

    it('keeps rules collected by use(module)', () => {
      const { distillery, box } = createModule();
      const collector = distillery.artifactCollector('readable');
      collector.use(box);
      const before = distillery.renderStyles(collector);

      collector.useHandles([box.handles.root]);

      expect(distillery.renderStyles(collector)).toBe(before);
      expect(before).toContain('.box-root:focus{outline:none}');
      expect(before).toContain('.box-root + .box-other{margin:0}');
    });

    it('keeps rules collected by stylesheetCollector', () => {
      const { distillery, box } = createModule();
      const collector = distillery.stylesheetCollector();
      const before = distillery.renderStyles(collector);

      collector.useHandles([box.handles.root]);

      expect(distillery.renderStyles(collector)).toBe(before);
    });

    it('adds newly live rules in authored order', () => {
      const { distillery, box } = createModule();
      const collector = distillery.artifactCollector('readable');
      collector.useHandles([box.handles.root]);
      expect(distillery.renderStyles(collector)).toContain(
        '@media (max-width:400px){.box-root{color:blue}}'
      );

      collector.useHandles([box.handles.other]);

      expect(distillery.renderStyles(collector)).toContain(
        '@media (max-width:400px){.box-root{color:blue}.box-root + .box-other{margin:0}}'
      );
    });
  });

  it('names module-local var groups with the environment prefix and prunes unreachable defaults', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('chip', (t) => {
      const vars = t.vars('look', {
        bg: t.tokens.colors.surface,
        unusedBorder: t.tokens.colors.accent,
      });
      return {
        root: t.css`
          ${vars}
          background: ${vars.bg};
        `,
        loud: t.css`
          ${vars.set({ bg: t.tokens.colors.accent })}
        `,
      };
    });

    const collector = distillery.artifactCollector('readable');
    collector.useHandles([demo.handles.root, demo.handles.loud]);
    const css = distillery.renderStyles(collector);

    expect(css).toContain('--eui-chip-look-bg:var(--eui-colors-surface)');
    expect(css).toContain('background:var(--eui-chip-look-bg)');
    // `unusedBorder` is declared but never referenced, so its default (and
    // its theme dep) must be pruned from the payload.
    expect(css).not.toContain('unusedBorder');
    expect(css).not.toContain('aui');
  });

  it('emits t.vars defaults before .set() overrides when the override handle sorts first', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('chip', (t) => {
      const look = t.vars('look', { bg: t.tokens.colors.surface });
      return {
        root: t.css`
          ${look}
          background: ${look.bg};
        `,
        accent: t.css`
          ${look.set({ bg: t.tokens.colors.accent })}
        `,
      };
    });

    const collector = distillery.artifactCollector('readable');
    collector.useHandles([demo.handles.root, demo.handles.accent]);
    const css = distillery.renderStyles(collector);
    const defaults = '--eui-chip-look-bg:var(--eui-colors-surface)';
    const override = '--eui-chip-look-bg:var(--eui-colors-accent)';
    expect(css.indexOf(defaults)).toBeGreaterThan(-1);
    expect(css.indexOf(override)).toBeGreaterThan(-1);
    expect(css.indexOf(defaults)).toBeLessThan(css.indexOf(override));
  });
});

describe('nested Emotion-style css templates', () => {
  it('renders nested selectors and media in the stylesheet target', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('card', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
        &:hover {
          color: ${t.tokens.colors.accent};
        }
        @media (min-width: 600px) {
          padding: ${t.tokens.gap};
        }
      `,
    }));

    const css = distillery.renderStyles(distillery.stylesheetCollector());

    expect(css).toContain('.card-root{color:var(--eui-colors-ink)}');
    expect(css).toContain('.card-root:hover{color:var(--eui-colors-accent)}');
    expect(css).toContain('@media (min-width:600px){.card-root{padding:8px}}');
  });

  it('renders base rules before media blocks', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('deck', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
        @media (min-width: 600px) {
          color: ${t.tokens.colors.accent};
        }
        &:hover {
          color: ${t.tokens.colors.surface};
        }
      `,
    }));

    const css = distillery.renderStyles(distillery.stylesheetCollector());
    expect(css.indexOf('.deck-root{')).toBeLessThan(css.indexOf(':hover'));
    expect(css.indexOf(':hover')).toBeLessThan(css.indexOf('@media'));
  });

  // At equal specificity a base rule emitted after its `@media` override would win.
  it('emits base rules before an overriding media block when the module name sorts after `media`', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('zebra', (t) => ({
      root: t.css`
        grid-template-columns: repeat(4, 1fr);
      `,
      responsive: media('(max-width: 620px)', [
        rule(
          (selectors) => `${selectors.root}`,
          t.decls`
            grid-template-columns: 1fr;
          `
        ),
      ]),
    }));

    const css = distillery.renderStyles(distillery.stylesheetCollector());
    const baseIndex = css.indexOf(
      '.zebra-root{grid-template-columns:repeat(4,1fr)}'
    );
    const mediaIndex = css.indexOf('@media (max-width:620px)');
    expect(baseIndex).toBeGreaterThanOrEqual(0);
    expect(mediaIndex).toBeGreaterThanOrEqual(0);
    expect(baseIndex).toBeLessThan(mediaIndex);
  });

  // Regression for cross-module media ordering. When module `alpha` has a
  // `@media` block whose selector references a handle from module `zebra`,
  // `alpha` sorts before `zebra` alphabetically. Per-module media ranking
  // emitted `alpha`'s media before `zebra`'s base declaration, so at equal
  // specificity the base rule won and the responsive override never applied.
  // Global media ranking (all non-media before all media) fixes this.
  it('emits cross-module base rules before an overriding media block in an earlier-sorting module', () => {
    const distillery = createFixtureDistillery();
    const zebra = distillery.createStyleModule('zebra', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
      `,
    }));
    distillery.createStyleModule('alpha', (t) => ({
      responsive: media('(max-width: 620px)', [
        rule(
          // A foreign handle resolves through the call form, which returns the
          // bare class name. The property form is only defined for the rule's
          // own module's handles, and `alpha` has none — it exists purely to
          // own a media block that overrides another module's rule.
          (selectors) => `.${selectors(zebra.handles.root)}`,
          t.decls`
            color: ${t.tokens.colors.accent};
          `
        ),
      ]),
    }));

    const css = distillery.renderStyles(distillery.stylesheetCollector());
    const baseIndex = css.indexOf('.zebra-root{color:var(--eui-colors-ink)}');
    const mediaIndex = css.indexOf('@media (max-width:620px)');
    expect(baseIndex).toBeGreaterThanOrEqual(0);
    expect(mediaIndex).toBeGreaterThanOrEqual(0);
    expect(baseIndex).toBeLessThan(mediaIndex);
    // Both sides must resolve to the same single-class selector, or the
    // ordering assertion above proves nothing: `@media` adds no specificity, so
    // source order is the only thing deciding which of these two wins.
    expect(css).toContain(
      '@media (max-width:620px){.zebra-root{color:var(--eui-colors-accent)}}'
    );
  });

  it('emits a `container(...)` entry with an `@container` prelude', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('band', (t) => ({
      root: t.css`
        display: flex;
      `,
      wide: container('(min-width: 1080px)', [
        rule(
          (selectors) => `${selectors.root}`,
          t.decls`
            display: grid;
          `
        ),
      ]),
    }));

    const css = distillery.renderStyles(distillery.stylesheetCollector());
    expect(css).toContain(
      '@container (min-width:1080px){.band-root{display:grid}}'
    );
    expect(css).not.toContain('@media (min-width:1080px)');
  });

  // `@container` adds no specificity either, so the same ordering applies.
  it('emits base rules before an overriding container block when the module name sorts after `container`', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('zebra', (t) => ({
      root: t.css`
        grid-template-columns: repeat(4, 1fr);
      `,
      responsive: container('(min-width: 620px)', [
        rule(
          (selectors) => `${selectors.root}`,
          t.decls`
            grid-template-columns: 1fr;
          `
        ),
      ]),
    }));

    const css = distillery.renderStyles(distillery.stylesheetCollector());
    const baseIndex = css.indexOf(
      '.zebra-root{grid-template-columns:repeat(4,1fr)}'
    );
    const containerIndex = css.indexOf('@container (min-width:620px)');
    expect(baseIndex).toBeGreaterThanOrEqual(0);
    expect(containerIndex).toBeGreaterThanOrEqual(0);
    expect(baseIndex).toBeLessThan(containerIndex);
  });

  // `entryKey` is `media/${moduleName}/${authored path}`, so identical query
  // strings on a `media(...)` and a `container(...)` cannot collide in the
  // collector's dedupe map. Both must survive collection and emit separately.
  it('keeps a media and a container block with the same query as distinct entries', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('twin', (t) => ({
      root: t.css`
        display: flex;
      `,
      viewport: media('(min-width: 640px)', [
        rule(
          (selectors) => `${selectors.root}`,
          t.decls`
            color: ${t.tokens.colors.ink};
          `
        ),
      ]),
      inline: container('(min-width: 640px)', [
        rule(
          (selectors) => `${selectors.root}`,
          t.decls`
            color: ${t.tokens.colors.accent};
          `
        ),
      ]),
    }));

    const css = distillery.renderStyles(distillery.stylesheetCollector());
    expect(css).toContain(
      '@media (min-width:640px){.twin-root{color:var(--eui-colors-ink)}}'
    );
    expect(css).toContain(
      '@container (min-width:640px){.twin-root{color:var(--eui-colors-accent)}}'
    );
  });

  it('tree-shakes an uncollected handle and its nested block from artifacts', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('shake', (t) => ({
      kept: t.css`
        color: ${t.tokens.colors.ink};
        &:hover {
          color: ${t.tokens.colors.accent};
        }
      `,
      dropped: t.css`
        color: ${t.tokens.colors.surface};
        &:hover {
          outline: 1px solid ${t.tokens.colors.surface};
        }
      `,
    }));

    const collector = distillery.artifactCollector('readable');
    collector.useHandles([demo.handles.kept]);
    const css = distillery.renderStyles(collector);

    expect(css).toContain('.shake-kept:hover{color:var(--eui-colors-accent)}');
    expect(css).not.toContain('shake-dropped');
    expect(css).not.toContain('surface');
  });

  it('auto-collects a nested rule only when its self handle is collected', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('reach', (t) => ({
      button: t.css`
        color: ${t.tokens.colors.ink};
        &:hover {
          color: ${t.tokens.colors.accent};
        }
      `,
      other: t.css`
        color: ${t.tokens.colors.surface};
      `,
    }));

    const collector = distillery.artifactCollector('readable');
    collector.useHandles([demo.handles.other]);
    expect(distillery.renderStyles(collector)).not.toContain(':hover');

    collector.useHandles([demo.handles.button]);
    expect(distillery.renderStyles(collector)).toContain('.reach-button:hover');
  });

  it('captures cross-module handles in selector position with strict deps', () => {
    const distillery = createFixtureDistillery();
    const base = distillery.createStyleModule('base', (t) => ({
      mark: t.css`
        color: ${t.tokens.colors.ink};
      `,
    }));
    const overlay = distillery.createStyleModule('overlay', (t) => ({
      panel: t.css`
        color: ${t.tokens.colors.surface};
        ${base.handles.mark} & {
          outline: 1px solid ${t.tokens.colors.accent};
        }
      `,
    }));

    const partial = distillery.artifactCollector('readable');
    partial.useHandles([overlay.handles.panel]);
    expect(distillery.renderStyles(partial)).not.toContain('outline');

    const full = distillery.artifactCollector('readable');
    full.useHandles([base.handles.mark, overlay.handles.panel]);
    expect(distillery.renderStyles(full)).toContain(
      '.base-mark .overlay-panel{outline:1px solid var(--eui-colors-accent)}'
    );
  });

  it('stamps variant nested entries and keeps them off always-on collection', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('toned', (t) => ({
      tone: variants(
        ['loud'] as const,
        () => t.css`
        color: ${t.tokens.colors.ink};
        &:hover {
          color: ${t.tokens.colors.accent};
        }
      `
      ),
    }));

    const collector = distillery.artifactCollector('readable');
    collector.use(demo);
    expect(distillery.renderStyles(collector)).not.toContain('toned-tone');

    collector.useHandles([demo.handles.tone.loud]);
    expect(distillery.renderStyles(collector)).toContain(
      '.toned-tone-loud:hover'
    );
  });

  it('keeps brace-free templates on the fast path', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('plain', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
        background: ${t.tokens.colors.surface};
      `,
    }));

    const css = distillery.renderStyles(distillery.stylesheetCollector());
    expect(css).toContain(
      '.plain-root{color:var(--eui-colors-ink);background:var(--eui-colors-surface)}'
    );
  });

  it('rejects at-rules in declaration blocks case-insensitively', () => {
    const distillery = createFixtureDistillery();
    expect(() =>
      distillery.createStyleModule('blocked', (t) => ({
        root: t.css`color: red; @MEDIA (min-width: 0)`,
      }))
    ).toThrow(/declaration blocks only/);
  });

  it('throws when a handle is interpolated into declaration position', () => {
    const distillery = createFixtureDistillery();
    const base = distillery.createStyleModule('src', (t) => ({
      mark: t.css`color: ${t.tokens.colors.ink};`,
    }));
    expect(() =>
      distillery.createStyleModule('bad', (t) => ({
        root: t.css`color: ${base.handles.mark};`,
      }))
    ).toThrow(/compose with the emotion compat css/);
  });

  it('preserves source order for more than nine nested siblings', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('many', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
        &[data-k="0"] { order: 0; }
        &[data-k="1"] { order: 1; }
        &[data-k="2"] { order: 2; }
        &[data-k="3"] { order: 3; }
        &[data-k="4"] { order: 4; }
        &[data-k="5"] { order: 5; }
        &[data-k="6"] { order: 6; }
        &[data-k="7"] { order: 7; }
        &[data-k="8"] { order: 8; }
        &[data-k="9"] { order: 9; }
        &[data-k="10"] { order: 10; }
      `,
    }));

    const css = distillery.renderStyles(distillery.stylesheetCollector());
    expect(css.indexOf('[data-k="2"]')).toBeLessThan(
      css.indexOf('[data-k="10"]')
    );
    expect(css.indexOf('[data-k="9"]')).toBeLessThan(
      css.indexOf('[data-k="10"]')
    );
  });
});

describe('readable name guards', () => {
  it('throws when a distillery prefix is not a CSS identifier segment', () => {
    expect(() =>
      createDistillery({
        prefix: '1eui',
        themeScope: '.x',
        theme: {},
      })
    ).toThrow(/Distillery prefix/);
  });

  it('throws when hyphen-joined class names collide across modules', () => {
    const distillery = createFixtureDistillery();
    distillery.createStyleModule('card', (t) => ({
      header: {
        title: t.css`
          color: ${t.tokens.colors.ink};
        `,
      },
    }));
    expect(() =>
      distillery.createStyleModule('card-header', (t) => ({
        title: t.css`
          color: ${t.tokens.colors.accent};
        `,
      }))
    ).toThrow(/Readable class name "card-header-title"/);
  });

  it('throws when hyphen-joined local var names collide', () => {
    const distillery = createFixtureDistillery();
    expect(() =>
      distillery.createStyleModule('a', (t) => {
        const first = t.vars('b-c', { d: '1' });
        const second = t.vars('b', { 'c-d': '2' });
        return {
          root: t.css`
            ${first}${second}
          `,
        };
      })
    ).toThrow(/Readable CSS variable "--eui-a-b-c-d"/);
  });

  it('throws when a local var collides with a theme var readable name', () => {
    const distillery = createDistillery({
      prefix: 'eui',
      themeScope: '.x',
      theme: {
        chip: {
          look: {
            bg: lightDark('#fff', '#000'),
          },
        },
      },
    });
    expect(() =>
      distillery.createStyleModule('chip', (t) => {
        const look = t.vars('look', { bg: '#abc' });
        return {
          root: t.css`
            ${look}
            background: ${look.bg};
          `,
        };
      })
    ).toThrow(
      /Readable CSS variable "--eui-chip-look-bg" collides between theme var "chip\/look\/bg"/
    );
  });

  it('throws when a local var collides with a shared var readable name', () => {
    const distillery = createDistillery({
      prefix: 'eui',
      themeScope: '.x',
      theme: {},
      sharedVars: ['vars/chip/look-bg'],
    });
    expect(() =>
      distillery.createStyleModule('chip', (t) => {
        const look = t.vars('look', { bg: '#abc' });
        return {
          root: t.css`
            ${look}
            background: ${look.bg};
          `,
        };
      })
    ).toThrow(
      /Readable CSS variable "--eui-chip-look-bg" collides between shared var "vars\/chip\/look-bg"/
    );
  });

  it('lets two modules reference the same deep shared var', () => {
    const distillery = createDistillery({
      prefix: 'eui',
      themeScope: '.x',
      theme: {},
      sharedVars: ['vars/app/tone/foreground'],
    });
    const shared = contextualVar(
      'vars/app/tone/foreground',
      '--eui-app-tone-foreground'
    );

    expect(() => {
      distillery.createStyleModule('chip', (t) => ({
        root: t.css`color: ${shared};`,
      }));
      distillery.createStyleModule('badge', (t) => ({
        root: t.css`color: ${shared};`,
      }));
    }).not.toThrow();
  });

  it('throws when themeVars and sharedVars hyphenate to the same property', () => {
    expect(() =>
      createDistillery({
        prefix: 'eui',
        themeScope: '.x',
        theme: {
          colors: {
            ink: lightDark('#111', '#eee'),
          },
        },
        sharedVars: ['vars/colors/ink'],
      })
    ).toThrow(
      /Readable CSS variable "--eui-colors-ink" collides between theme var "colors\/ink"/
    );
  });

  it('throws when a short unshared contextual path hyphenates onto a theme var', () => {
    const distillery = createDistillery({
      prefix: 'eui',
      themeScope: '.x',
      theme: {
        tone: {
          foreground: lightDark('#111', '#eee'),
        },
      },
    });
    const leaked = contextualVar(
      'vars/tone/foreground',
      '--eui-tone-foreground'
    );
    expect(() =>
      distillery.createStyleModule('chip', (t) => ({
        root: t.css`color: ${leaked};`,
      }))
    ).toThrow(
      /Readable CSS variable "--eui-tone-foreground" collides between theme var "tone\/foreground"/
    );
  });
});

describe('theme variations', () => {
  const baseTheme = {
    colors: {
      ink: lightDark('#111', '#eee'),
      accent: lightDark('#06c', '#8cf'),
      border: '#ccc',
    },
    gap: cq('8px', '2cqi'),
  };

  const createVariedDistillery = (themeScope: string) =>
    createDistillery({
      prefix: 'eui',
      themeScope,
      theme: baseTheme,
      variations: {
        muted: {
          colors: { accent: '#0077cc' },
        },
        highContrast: {
          media: '(prefers-contrast: more)',
          variation: {
            colors: {
              ink: lightDark('#000', '#fff'),
            },
          },
        },
        darkInk: {
          colors: { ink: lightDark('#111', '#000') },
        },
      },
    });

  const collectAccent = (
    distillery: ReturnType<typeof createVariedDistillery>
  ) => {
    distillery.createStyleModule('demo', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.accent};
        background: ${t.tokens.colors.ink};
        border-color: ${t.tokens.colors.border};
      `,
    }));
    return distillery.stylesheetCollector();
  };

  it('does not emit declared variations until they are named at render', () => {
    const withVariations = createVariedDistillery('.eui-view');
    const withoutVariations = createDistillery({
      prefix: 'eui',
      themeScope: '.eui-view',
      theme: baseTheme,
    });
    const variedCss = withVariations.renderStyles(
      collectAccent(withVariations)
    );
    const baseCss = withoutVariations.renderStyles(
      collectAccent(withoutVariations)
    );
    expect(variedCss).toBe(baseCss);
    expect(variedCss).not.toContain('0077cc');
    expect(variedCss).not.toContain('prefers-contrast');
  });

  it('flattens a selected variation into themeScope at the same declaration count', () => {
    const distillery = createVariedDistillery('.eui-view');
    const collector = collectAccent(distillery);
    const base = distillery.renderStyles(collector);
    const selected = distillery.renderStyles(collector, undefined, {
      flatten: 'muted',
    });
    expect(selected).toContain('--eui-colors-accent:#0077cc');
    expect(selected).not.toContain('data-eui-theme');
    expect(selected.match(/\{/g)?.length).toBe(base.match(/\{/g)?.length);
  });

  it('emits alternate diffs under a class-composed selector', () => {
    const distillery = createVariedDistillery('.eui-view');
    const css = distillery.renderStyles(collectAccent(distillery), undefined, {
      alternates: [
        { variation: 'muted', selector: '[data-eui-theme="muted"]' },
      ],
    });
    expect(css).toContain(
      '.eui-view{--eui-colors-accent:light-dark(#06c,#8cf);--eui-colors-border:#ccc;--eui-colors-ink:light-dark(#111,#eee)}'
    );
    expect(css).toContain(
      '.eui-view[data-eui-theme="muted"]{--eui-colors-accent:#0077cc}'
    );
  });

  it('emits alternate diffs under :host()', () => {
    const distillery = createVariedDistillery(':host');
    const css = distillery.renderStyles(collectAccent(distillery), undefined, {
      alternates: [
        { variation: 'muted', selector: '[data-eui-theme="muted"]' },
      ],
    });
    expect(css).toContain(
      ':host([data-eui-theme="muted"]){--eui-colors-accent:#0077cc}'
    );
  });

  it('keeps the base primary block when flattening a media variation and wraps the diff', () => {
    const distillery = createVariedDistillery('.eui-view');
    const collector = collectAccent(distillery);
    const selected = distillery.renderStyles(collector, undefined, {
      flatten: 'highContrast',
    });
    expect(selected).toContain(
      '.eui-view{--eui-colors-accent:light-dark(#06c,#8cf);--eui-colors-border:#ccc;--eui-colors-ink:light-dark(#111,#eee)}'
    );
    expect(selected).toContain(
      '@media (prefers-contrast:more){.eui-view{--eui-colors-ink:light-dark(#000,#fff)}}'
    );

    const alternate = distillery.renderStyles(collector, undefined, {
      alternates: [{ variation: 'highContrast' }],
    });
    expect(alternate).toContain(
      '@media (prefers-contrast:more){.eui-view{--eui-colors-ink:light-dark(#000,#fff)}}'
    );
  });

  it('lets themeValueOverrides win over a flattened variation', () => {
    const distillery = createVariedDistillery('.eui-view');
    const css = distillery.renderStyles(collectAccent(distillery), undefined, {
      flatten: 'muted',
      themeValueOverrides: { 'colors/accent': '#ff00ff' },
    });
    expect(css).toContain('--eui-colors-accent:#ff00ff');
    expect(css).not.toContain('#0077cc');
  });

  it('throws for an unknown variation name', () => {
    const distillery = createVariedDistillery('.eui-view');
    const collector = collectAccent(distillery);
    expect(() =>
      distillery.renderStyles(collector, undefined, { flatten: 'missing' })
    ).toThrow(/Unknown variation "missing"/);
  });

  it('throws when a non-media alternate omits a selector', () => {
    const distillery = createVariedDistillery('.eui-view');
    const collector = collectAccent(distillery);
    expect(() =>
      distillery.renderStyles(collector, undefined, {
        alternates: [{ variation: 'muted' }],
      })
    ).toThrow(/needs a selector/);
  });

  it('emits a scheme-varying token as a literal under scheme and as light-dark() without it', () => {
    const distillery = createVariedDistillery('.eui-view');
    const collector = collectAccent(distillery);
    const base = distillery.renderStyles(collector);
    const light = distillery.renderStyles(collector, undefined, {
      scheme: 'light',
    });
    const dark = distillery.renderStyles(collector, undefined, {
      scheme: 'dark',
    });
    expect(base).toContain('--eui-colors-accent:light-dark(#06c,#8cf)');
    expect(light).toContain('--eui-colors-accent:#06c');
    expect(dark).toContain('--eui-colors-accent:#8cf');
    expect(light).not.toContain('light-dark(');
    expect(dark).not.toContain('light-dark(');
  });

  it('emits a scheme-invariant token as the same bare value with or without scheme', () => {
    const distillery = createVariedDistillery('.eui-view');
    const collector = collectAccent(distillery);
    const base = distillery.renderStyles(collector);
    const light = distillery.renderStyles(collector, undefined, {
      scheme: 'light',
    });
    const dark = distillery.renderStyles(collector, undefined, {
      scheme: 'dark',
    });
    expect(base).toContain('--eui-colors-border:#ccc');
    expect(light).toContain('--eui-colors-border:#ccc');
    expect(dark).toContain('--eui-colors-border:#ccc');
  });

  it('flattens a variation path to that variation under scheme, not the base', () => {
    const distillery = createVariedDistillery('.eui-view');
    const css = distillery.renderStyles(collectAccent(distillery), undefined, {
      scheme: 'light',
      flatten: 'muted',
    });
    expect(css).toContain('--eui-colors-accent:#0077cc');
    expect(css).not.toContain('#06c');
  });

  it('leaves an alternate block at the alternate value for the selected scheme', () => {
    const distillery = createVariedDistillery('.eui-view');
    const css = distillery.renderStyles(collectAccent(distillery), undefined, {
      scheme: 'light',
      alternates: [
        { variation: 'muted', selector: '[data-eui-theme="muted"]' },
      ],
    });
    expect(css).toContain(
      '.eui-view{--eui-colors-accent:#06c;--eui-colors-border:#ccc;--eui-colors-ink:#111}'
    );
    expect(css).toContain(
      '.eui-view[data-eui-theme="muted"]{--eui-colors-accent:#0077cc}'
    );
  });

  it('lets themeValueOverrides win over scheme', () => {
    const distillery = createVariedDistillery('.eui-view');
    const css = distillery.renderStyles(collectAccent(distillery), undefined, {
      scheme: 'light',
      themeValueOverrides: { 'colors/accent': '#ff00ff' },
    });
    expect(css).toContain('--eui-colors-accent:#ff00ff');
    expect(css).not.toContain('#06c');
  });

  it('still emits a diff that collapses to the primary value under scheme', () => {
    const distillery = createVariedDistillery('.eui-view');
    const css = distillery.renderStyles(collectAccent(distillery), undefined, {
      scheme: 'light',
      alternates: [
        { variation: 'darkInk', selector: '[data-eui-theme="dark-ink"]' },
      ],
    });
    expect(css).toContain(
      '.eui-view{--eui-colors-accent:#06c;--eui-colors-border:#ccc;--eui-colors-ink:#111}'
    );
    expect(css).toContain(
      '.eui-view[data-eui-theme="dark-ink"]{--eui-colors-ink:#111}'
    );
  });
});

const collectWarnings = () => {
  const warnings: string[] = [];
  return { warnings, warn: (message: string) => warnings.push(message) };
};

describe('no-op handle pruning', () => {
  const createDevDistillery = () => createFixtureDistillery({ dev: true });

  it('does not warn about no-op handles when `dev` is false', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('quiet', (t) => ({
      empty: t.css``,
      root: t.css`
        color: red;
      `,
    }));
    const { warnings, warn } = collectWarnings();
    const compact = distillery.artifactCollector('compact', { warn });
    expect(compact.useHandles([demo.handles.empty, demo.handles.root])).toEqual(
      [demo.handles.root]
    );
    expect(warnings).toEqual([]);
    expect(distillery.dev).toBe(false);
  });

  it('warns once per empty unreferenced handle and drops it only in compact mode', () => {
    const distillery = createDevDistillery();
    const demo = distillery.createStyleModule('frame', (t) => ({
      content: t.css``,
      title: t.css`
        color: ${t.tokens.colors.ink};
      `,
    }));
    const { warnings, warn } = collectWarnings();

    const compact = distillery.artifactCollector('compact', { warn });
    const compactKept = compact.useHandles([
      demo.handles.content,
      demo.handles.title,
    ]);
    expect(compactKept).toEqual([demo.handles.title]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"frame"');
    expect(warnings[0]).toContain('"content"');
    const compactCss = distillery.renderStyles(compact);
    expect(compactCss).not.toMatch(/\{\}/);
    expect(compactCss).toContain('.a{color:var(--a)}');

    const readable = distillery.artifactCollector('readable', { warn });
    const readableKept = readable.useHandles([
      demo.handles.content,
      demo.handles.title,
    ]);
    expect(readableKept).toEqual([demo.handles.content, demo.handles.title]);
    expect(warnings).toHaveLength(1);
    const readableCss = distillery.renderStyles(readable);
    expect(readableCss).not.toContain('.frame-content{');
    expect(readableCss).toContain('.frame-title{color:var(--eui-colors-ink)}');
  });

  it('keeps an empty handle targeted by a rule and still drops the empty block', () => {
    const distillery = createDevDistillery();
    const demo = distillery.createStyleModule('code', (t) => ({
      root: t.css``,
      pre: rule(
        (selectors) => `${selectors.root} pre`,
        t.decls`
          color: ${t.tokens.colors.ink};
        `
      ),
    }));
    const { warnings, warn } = collectWarnings();

    const compact = distillery.artifactCollector('compact', { warn });
    expect(compact.useHandles([demo.handles.root])).toEqual([
      demo.handles.root,
    ]);
    expect(warnings).toEqual([]);
    expect(distillery.renderStyles(compact)).toBe(
      '.eui-view{--a:light-dark(#111,#eee)}.a pre{color:var(--a)}'
    );

    const readable = distillery.artifactCollector('readable', { warn });
    expect(readable.useHandles([demo.handles.root])).toEqual([
      demo.handles.root,
    ]);
    expect(warnings).toEqual([]);
    expect(distillery.renderStyles(readable)).toBe(
      '.eui-view{--eui-colors-ink:light-dark(#111,#eee)}.code-root pre{color:var(--eui-colors-ink)}'
    );
  });

  it('keeps a handle with an empty self block and non-empty nested rules', () => {
    const distillery = createDevDistillery();
    const demo = distillery.createStyleModule('title', (t) => ({
      hero: t.css`
        & h2 {
          font-size: 2rem;
        }
        & p {
          color: ${t.tokens.colors.ink};
        }
      `,
    }));
    const { warnings, warn } = collectWarnings();
    const collector = distillery.artifactCollector('readable', { warn });
    expect(collector.useHandles([demo.handles.hero])).toEqual([
      demo.handles.hero,
    ]);
    expect(warnings).toEqual([]);
    const css = distillery.renderStyles(collector);
    expect(css).not.toContain('.title-hero{');
    expect(css).toContain('.title-hero h2{font-size:2rem}');
    expect(css).toContain('.title-hero p{color:var(--eui-colors-ink)}');
  });

  it('never prunes a handle whose declarations are only a local-var marker', () => {
    const distillery = createDevDistillery();
    const demo = distillery.createStyleModule('chip', (t) => {
      const look = t.vars('look', { bg: t.tokens.colors.surface });
      return {
        root: t.css`
          ${look}
        `,
      };
    });
    const { warnings, warn } = collectWarnings();
    const collector = distillery.artifactCollector('compact', { warn });
    expect(collector.useHandles([demo.handles.root])).toEqual([
      demo.handles.root,
    ]);
    expect(warnings).toEqual([]);
    expect(collector.createResolver().className(demo.handles.root.key)).toBe(
      'a'
    );
  });

  it('does not let a pruned handle consume a compact name', () => {
    const distillery = createDevDistillery();
    const demo = distillery.createStyleModule('pack', (t) => ({
      empty: t.css``,
      mid: t.css`
        display: block;
      `,
      root: t.css`
        color: red;
      `,
    }));
    const { warn } = collectWarnings();
    const collector = distillery.artifactCollector('compact', { warn });
    collector.useHandles([
      demo.handles.empty,
      demo.handles.mid,
      demo.handles.root,
    ]);
    const resolver = collector.createResolver();
    expect(resolver.className(demo.handles.mid.key)).toBe('a');
    expect(resolver.className(demo.handles.root.key)).toBe('b');
  });

  it('prunes the same handle from compact artifact and stylesheet collectors', () => {
    const distillery = createDevDistillery();
    const demo = distillery.createStyleModule('stack', (t) => ({
      spacing: t.css``,
      root: t.css`
        color: red;
      `,
    }));
    const { warnings, warn } = collectWarnings();
    const artifact = distillery.artifactCollector('compact', { warn });
    expect(
      artifact.useHandles([demo.handles.spacing, demo.handles.root])
    ).toEqual([demo.handles.root]);
    const sheet = distillery.stylesheetCollector('compact', { warn });
    expect(warnings).toHaveLength(1);
    const artifactCss = distillery.renderStyles(artifact);
    const sheetCss = distillery.renderStyles(sheet);
    expect(artifactCss).toContain('.a{color:red}');
    expect(sheetCss).toContain('.a{color:red}');
    expect(artifactCss).not.toMatch(/\{\}/);
    expect(sheetCss).not.toMatch(/\{\}/);
  });

  it('does not resolve a blank rule selector that names an uncollected handle', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('code', (t) => ({
      root: t.css`
        color: red;
      `,
      unused: t.css`
        color: blue;
      `,
      pre: rule((selectors) => `${selectors.unused} pre`, t.decls``),
    }));
    const collector = distillery.artifactCollector('compact');
    collector.use(demo.handles.root);
    collector.use(demo.handles.pre);
    expect(distillery.renderStyles(collector)).toContain('.a{color:red}');
    expect(distillery.renderStyles(collector)).not.toContain('blue');
    expect(distillery.renderStyles(collector)).not.toMatch(/\{\}/);
  });

  it('prunes a handle whose only nested block has no rules inside it', () => {
    const distillery = createDevDistillery();
    const demo = distillery.createStyleModule('shell', (t) => ({
      root: t.css`
        @media (min-width: 600px) {
        }
      `,
      ink: t.css`
        color: red;
      `,
    }));
    const { warnings, warn } = collectWarnings();
    const collector = distillery.artifactCollector('compact', { warn });
    expect(collector.useHandles([demo.handles.root, demo.handles.ink])).toEqual(
      [demo.handles.ink]
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"root"');
    const resolver = collector.createResolver();
    expect(resolver.className(demo.handles.ink.key)).toBe('a');
    expect(distillery.renderStyles(collector)).toBe('.a{color:red}');
  });

  it('ignores a collector options bag that tries to override distillery config', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('sealed', (t) => ({
      empty: t.css``,
      root: t.css`
        color: red;
      `,
    }));
    const { warnings, warn } = collectWarnings();
    const smuggled = { warn, dev: true, names: 'readable' } as Pick<
      StylesCollectorOptions,
      'warn'
    >;
    const collector = distillery.artifactCollector('compact', smuggled);

    expect(collector.names).toBe('compact');
    expect(
      collector.useHandles([demo.handles.empty, demo.handles.root])
    ).toEqual([demo.handles.root]);
    expect(warnings).toEqual([]);
  });

  it('does not emit a comment-only handle as an empty block', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('note', (t) => ({
      root: t.css`
        /* keep */
      `,
      ink: t.css`
        color: red;
      `,
    }));
    const collector = distillery.artifactCollector('compact');
    expect(collector.useHandles([demo.handles.root, demo.handles.ink])).toEqual(
      [demo.handles.ink]
    );
    const css = distillery.renderStyles(collector);
    expect(css).toContain('.a{color:red}');
    expect(css).not.toMatch(/\{\}/);
  });
});

// A DOM sink over a stub document whose flushes run only when the test says.
const manualDomSink = () => {
  const queued: Array<() => void> = [];
  const appended: StyleElementLike[] = [];
  const sink = createDomSink({
    document: {
      createElement: () => ({ textContent: null }),
      head: {
        appendChild: () => {
          throw new Error('Expected the parent option to be used.');
        },
      },
    },
    parent: { appendChild: (node) => appended.push(node) },
    schedule: (flush) => queued.push(flush),
  });
  return {
    sink,
    pending: () => queued.length,
    flush: (): string | null => {
      queued.splice(0).forEach((flush) => flush());
      return appended[0]?.textContent ?? null;
    },
  };
};

describe('distillery.liveCollection', () => {
  const createButton = (
    distillery: ReturnType<typeof createFixtureDistillery>
  ) =>
    distillery.createStyleModule('button', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
      `,
      icon: t.css`
        margin: ${t.tokens.gap};
      `,
      hover: rule(
        (h) => `${h.root}:hover`,
        t.decls`
          color: ${t.tokens.colors.accent};
        `
      ),
    }));

  it('returns readable class names while collecting', () => {
    const distillery = createFixtureDistillery();
    const button = createButton(distillery);
    const live = distillery.liveCollection();

    expect(
      live.resolveClassName(button.handles.root, button.handles.icon)
    ).toBe('button-root button-icon');
    expect(live.resolveClassName()).toBe('');
  });

  it('matches a two-pass readable artifact render', () => {
    const distillery = createFixtureDistillery();
    const button = createButton(distillery);
    const live = distillery.liveCollection();
    live.resolveClassName(button.handles.root);
    live.resolveClassName(button.handles.icon, button.handles.root);

    const collector = distillery.artifactCollector('readable');
    collector.useHandles([button.handles.root]);
    collector.useHandles([button.handles.icon, button.handles.root]);
    const resolver = collector.createResolver();

    expect(live.css()).toBe(distillery.renderStyles(collector, resolver));
    expect(live.css()).toContain('.button-root:hover');
  });

  it('forwards render options to css()', () => {
    const distillery = createFixtureDistillery();
    const button = createButton(distillery);
    const live = distillery.liveCollection({ render: { scheme: 'dark' } });
    live.resolveClassName(button.handles.root);

    expect(live.css()).toContain('--eui-colors-ink:#eee');
  });

  it('invalidates the sink for new handles only', () => {
    const distillery = createFixtureDistillery();
    const button = createButton(distillery);
    const dom = manualDomSink();
    const live = distillery.liveCollection({ sink: dom.sink });
    expect(dom.pending()).toBe(0);
    expect(dom.flush()).toBeNull();

    live.resolveClassName(button.handles.root);
    expect(dom.pending()).toBe(1);
    expect(dom.flush()).toContain('.button-root{');

    live.resolveClassName(button.handles.root);
    expect(dom.pending()).toBe(0);
  });

  it('re-flushes when a handle resolves after the first flush', () => {
    const distillery = createFixtureDistillery();
    const button = createButton(distillery);
    const dom = manualDomSink();
    const live = distillery.liveCollection({ sink: dom.sink });

    live.resolveClassName(button.handles.root);
    expect(dom.flush()).not.toContain('button-icon');

    // A suspended subtree resolves after the host has already painted.
    live.resolveClassName(button.handles.icon);
    const css = dom.flush();
    expect(css).toContain('.button-icon{margin:8px}');
    expect(css).toBe(live.css());
  });

  it('flushes globals collected through the exposed collector', () => {
    const distillery = createFixtureDistillery();
    const button = createButton(distillery);
    const em = createEmotion(distillery);
    const injectHtml = (): void => em.injectGlobal`
      html {
        color-scheme: light dark;
      }
    `;
    injectHtml();
    const dom = manualDomSink();
    const live = distillery.liveCollection({ sink: dom.sink });
    live.resolveClassName(button.handles.root);
    expect(dom.flush()).not.toContain('html');

    for (const module of em.globalModules()) {
      live.collector.use(module);
    }
    expect(dom.flush()).toContain('html{color-scheme:light dark}');
  });

  it('flushes theme vars collected through the exposed collector', () => {
    const distillery = createFixtureDistillery();
    const dom = manualDomSink();
    const live = distillery.liveCollection({ sink: dom.sink });

    live.collector.useThemeVar('colors/surface');
    expect(dom.flush()).toBe(
      '.eui-view{--eui-colors-surface:light-dark(#fff,#000)}'
    );
  });

  it('resolves Emotion css wrappers to their readable class', () => {
    const distillery = createFixtureDistillery();
    const em = createEmotion(distillery);
    const wrapper = em.css`
      color: red;
    `;
    const live = distillery.liveCollection();

    expect(live.resolveClassName(wrapper)).toBe(String(wrapper));
    expect(live.css()).toContain(`.${String(wrapper)}{color:red}`);
  });
});

describe('distillery.owns', () => {
  const createDemo = (distillery: ReturnType<typeof createFixtureDistillery>) =>
    distillery.createStyleModule('demo', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
      `,
    }));

  it('recognizes its own handles, by object or by key', () => {
    const distillery = createFixtureDistillery();
    const demo = createDemo(distillery);

    expect(distillery.owns(demo.handles.root)).toBe(true);
    expect(distillery.owns({ key: demo.handles.root.key })).toBe(true);
    expect(distillery.owns({ key: 'demo/missing' })).toBe(false);
  });

  it('rejects a handle from another distillery even when keys coincide', () => {
    const mine = createFixtureDistillery();
    const theirs = createFixtureDistillery();
    createDemo(mine);
    const foreign = createDemo(theirs);

    expect(mine.owns(foreign.handles.root)).toBe(false);
    expect(theirs.owns(foreign.handles.root)).toBe(true);
  });

  it('recognizes its own Emotion wrappers and rejects foreign ones', () => {
    const mine = createFixtureDistillery();
    const theirs = createFixtureDistillery();
    const wrapper = createEmotion(mine).css`
      color: red;
    `;
    const foreign = createEmotion(theirs).css`
      color: red;
    `;

    expect(wrapper).not.toBe(mine.registry.handle(wrapper.key));
    expect(mine.owns(wrapper)).toBe(true);
    expect(mine.owns(foreign)).toBe(false);
    expect(theirs.owns(foreign)).toBe(true);
  });

  it('lets a live collection resolve class names by key', () => {
    const distillery = createFixtureDistillery();
    const demo = createDemo(distillery);
    const live = distillery.liveCollection();

    expect(live.resolveClassName({ key: demo.handles.root.key })).toBe(
      'demo-root'
    );
  });
});

describe('resolveClassNames', () => {
  it('falls back to readable names without a context', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('demo', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
      `,
      icon: t.css`
        margin: ${t.tokens.gap};
      `,
    }));

    expect(resolveClassNames(undefined, demo.handles.root)).toBe('demo-root');
    expect(resolveClassNames(null, demo.handles.root, demo.handles.icon)).toBe(
      'demo-root demo-icon'
    );
    expect(resolveClassNames(undefined)).toBe('');
  });

  it('collects through a context when one is present', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('demo', (t) => ({
      root: t.css`
        color: ${t.tokens.colors.ink};
      `,
    }));
    const live = distillery.liveCollection();

    expect(live.css()).not.toContain('.demo-root{');
    expect(resolveClassNames(live, demo.handles.root)).toBe('demo-root');
    expect(live.css()).toContain('.demo-root{');
  });

  it('delegates all handles and returns the context-specific names', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('demo', (t) => ({
      root: t.css`
        color: red;
      `,
      icon: t.css`
        margin: 0;
      `,
    }));
    const resolveClassName = vi.fn(() => 'a b');

    expect(
      resolveClassNames(
        { resolveClassName },
        demo.handles.root,
        demo.handles.icon
      )
    ).toBe('a b');
    expect(resolveClassName).toHaveBeenCalledExactlyOnceWith(
      demo.handles.root,
      demo.handles.icon
    );
  });
});

describe('t.vars value validation at render', () => {
  const unbranded = {
    toString: () => '#f00',
  } as unknown as CssValue;

  it('rejects an unbranded object as a reachable default', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('chip', (t) => {
      const look = t.vars('look', { bg: unbranded });
      return {
        root: t.css`
          ${look}
          background: ${look.bg};
        `,
      };
    });
    const collector = distillery.artifactCollector('readable');
    collector.useHandles([demo.handles.root]);

    expect(() => distillery.renderStyles(collector)).toThrow(
      't.vars(...) value must be a string, number, theme token, contextual var, scale token, or local var ref; received object.'
    );
  });

  it('rejects an unbranded object in a set() override', () => {
    const distillery = createFixtureDistillery();
    const demo = distillery.createStyleModule('chip', (t) => {
      const look = t.vars('look', { bg: '#fff' });
      return {
        loud: t.css`
          ${look.set({ bg: unbranded })}
        `,
      };
    });
    const collector = distillery.artifactCollector('readable');
    collector.useHandles([demo.handles.loud]);

    expect(() => distillery.renderStyles(collector)).toThrow(
      /received object\.$/
    );
  });
});

describe('distillery.contextualVar', () => {
  const createShared = (
    options: Pick<DistilleryOptions, 'dev' | 'warn'> = {}
  ) =>
    createDistillery({
      prefix: 'eui',
      themeScope: '.x',
      theme: {},
      sharedVars: ['vars/tone'],
      ...options,
    });

  it('derives the custom property from the prefix and path', () => {
    const distillery = createShared();
    const tone = distillery.contextualVar('vars/tone');

    expect(tone.path).toBe('vars/tone');
    expect(tone.ref).toBe('var(--eui-tone)');
    expect(String(tone.name)).toBe('--eui-tone');
  });

  it('throws for a path not declared in sharedVars', () => {
    const distillery = createShared();

    expect(() => distillery.contextualVar('vars/missing')).toThrow(
      'declare "vars/missing" in createDistillery({ sharedVars })'
    );
  });

  it('warns in dev when a hand-built shared var uses another name', () => {
    const { warnings, warn } = collectWarnings();
    const distillery = createShared({ dev: true, warn });
    const drifted = contextualVar('vars/tone', '--slide-vars-tone');

    distillery.createStyleModule('chip', (t) => ({
      root: t.css`
        color: ${drifted};
      `,
      loud: t.css`
        outline-color: ${drifted};
      `,
    }));

    expect(warnings).toEqual([
      'Style module "chip" interpolates shared var "vars/tone" as "--slide-vars-tone" instead of "--eui-tone"; build it with distillery.contextualVar("vars/tone") so readable and compact names agree.',
    ]);
  });

  it('compares each interpolation exactly, so a prefix match or a correct sibling does not mask drift', () => {
    const { warnings, warn } = collectWarnings();
    const distillery = createShared({ dev: true, warn });
    const superset = contextualVar('vars/tone', '--eui-tone-custom');
    const drifted = contextualVar('vars/tone', '--slide-vars-tone');

    distillery.createStyleModule('chip', (t) => ({
      root: t.css`
        color: ${superset};
      `,
      loud: t.css`
        color: ${distillery.contextualVar('vars/tone')};
        outline-color: ${drifted};
        ${drifted.name}: red;
      `,
    }));

    expect(warnings).toEqual([
      expect.stringContaining('as "--eui-tone-custom" instead of "--eui-tone"'),
      expect.stringContaining('as "--slide-vars-tone" instead of "--eui-tone"'),
    ]);
  });

  it('warns for a drifted var inside a local-var override', () => {
    const { warnings, warn } = collectWarnings();
    const distillery = createShared({ dev: true, warn });
    const drifted = contextualVar('vars/tone', '--slide-vars-tone');

    distillery.createStyleModule('chip', (t) => {
      const look = t.vars('look', { bg: '#fff' });
      return {
        root: t.css`
          ${look}
          background: ${look.bg};
        `,
        loud: t.css`
          ${look.set({ bg: drifted })}
        `,
      };
    });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"vars/tone"');
  });

  it('stays quiet for a derived var, a foreign var, or outside dev', () => {
    const { warnings, warn } = collectWarnings();
    const distillery = createShared({ dev: true, warn });
    const foreign = contextualVar('vars/other/tone', '--other-tone');

    distillery.createStyleModule('chip', (t) => {
      const look = t.vars('look', {
        bg: distillery.contextualVar('vars/tone'),
      });
      return {
        root: t.css`
          ${look}
          color: ${distillery.contextualVar('vars/tone')};
          border-color: ${foreign};
        `,
      };
    });
    expect(warnings).toEqual([]);

    const quiet = createShared({ warn });
    quiet.createStyleModule('chip', (t) => ({
      root: t.css`
        color: ${contextualVar('vars/tone', '--slide-vars-tone')};
      `,
    }));
    expect(warnings).toEqual([]);
  });

  it('routes collector no-op warnings through the distillery sink', () => {
    const { warnings, warn } = collectWarnings();
    const distillery = createFixtureDistillery({ dev: true, warn });
    const demo = distillery.createStyleModule('quiet', (t) => ({
      empty: t.css``,
    }));

    distillery.artifactCollector('compact').useHandles([demo.handles.empty]);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('handle "empty" has no declarations');
  });
});

describe('module registration', () => {
  const create = () =>
    createDistillery({ prefix: 'eui', themeScope: '.eui-view', theme: {} });

  it('registers thousands of modules in near-linear time', () => {
    const distillery = create();
    const start = performance.now();
    for (let index = 0; index < 5000; index += 1) {
      distillery.createStyleModule(`m${index}`, (t) => ({
        root: t.css`color: red;`,
      }));
    }

    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('claims no names for a module that fails to register', () => {
    const distillery = create();
    distillery.createStyleModule('a-b', (t) => ({ c: t.css`color: red;` }));

    expect(() =>
      distillery.createStyleModule('a', (t) => ({
        fresh: t.css`color: red;`,
        'b-c': t.css`color: red;`,
      }))
    ).toThrow(/collides/);
    expect(() =>
      distillery.createStyleModule('a', (t) => ({
        fresh: t.css`color: red;`,
      }))
    ).not.toThrow();
  });
});

describe('injectGlobal size limit', () => {
  it('rejects a template with more than 1000 rules instead of reordering them', () => {
    const distillery = createDistillery({
      prefix: 'eui',
      themeScope: '.eui-view',
      theme: {},
    });
    const emotion = createEmotion(distillery);
    const rules = Array.from(
      { length: 1001 },
      (_, index) => `.r${index}{color:red}`
    );

    expect(() =>
      emotion.injectGlobal(
        Object.assign([rules.join('')], { raw: [rules.join('')] }) as never
      )
    ).toThrow(/more than 1000 nested blocks/);
  });
});
