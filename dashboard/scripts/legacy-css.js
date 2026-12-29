// Vite plugin for the TV build. The TV runs Chromium 76; two things in the built CSS need it:
// - Svelte scopes selectors with :where(.svelte-…) (Chromium 88). Every rule using it would be
//   dropped, so it becomes the plain class. That raises those selectors' specificity a little,
//   always on the more specific (descendant) rules, which keeps the intended overrides.
// - Flex `gap` (Chromium 84). Every flex container with a gap also gets `container > * + *` margins
//   of the same size. Grid gaps are left alone (Chromium 66). It covers the patterns the views use:
//   a gap on the flex rule itself, or on a later rule for the same element (an override).
//   Known approximation: a child that sets its own margin on that side keeps it, not gap + margin.

export function legacyCss() {
  return {
    name: 'tv-legacy-css',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type === 'asset' && file.fileName.endsWith('.css')) file.source = toChromium76(String(file.source));
        }
      },
    },
  };
}

export function toChromium76(css) {
  return shimFlexGap(css.replace(/:where\((\.[\w-]+)\)/g, '$1'));
}

export function shimFlexGap(css) {
  const nodes = parse(css, { i: 0 });
  const flex = new Map(); // last-compound class key -> 'row' | 'column'
  walk(nodes, (rule) => {
    const d = decls(rule.body);
    if (!/^(inline-)?flex$/.test(d.display || '')) return;
    for (const sel of splitTop(rule.sel, ',')) flex.set(classKey(sel), /column/.test(d['flex-direction'] || '') ? 'column' : 'row');
  });
  walk(nodes, (rule, siblings, index) => {
    const d = decls(rule.body);
    if (!('gap' in d || 'row-gap' in d || 'column-gap' in d)) return;
    if (d.display && !/^(inline-)?flex$/.test(d.display)) return; // grid: native gap works
    const parts = (d.gap || '').split(/\s+/).filter(Boolean);
    const rowGap = d['row-gap'] || parts[0];
    const colGap = d['column-gap'] || parts[1] || parts[0];
    const extra = [];
    for (const sel of splitTop(rule.sel, ',')) {
      let dir = d['flex-direction'] ? (/column/.test(d['flex-direction']) ? 'column' : 'row') : null;
      if (!dir) dir = d.display ? 'row' : directionOf(sel, flex);
      if (!dir) continue; // not a flex container we know of
      const size = dir === 'row' ? colGap : rowGap;
      if (!size || /^0(px)?$/.test(size)) continue;
      extra.push(sel + '>*+*{' + (dir === 'row' ? 'margin-left:' : 'margin-top:') + size + '}');
    }
    if (extra.length) siblings.splice(index + 1, 0, { raw: extra.join('') });
  });
  return serialize(nodes);
}

// Classes of a selector's last compound, e.g. ".photos .info.svelte-x" -> "info svelte-x".
function classKey(sel) {
  const last = sel.trim().split(/[\s>+~]+/).pop() || '';
  return (last.match(/\.[\w-]+/g) || []).map((c) => c.slice(1)).sort().join(' ');
}
function directionOf(sel, flex) {
  const mine = new Set(classKey(sel).split(' ').filter(Boolean));
  for (const [key, dir] of flex) {
    const need = key.split(' ').filter(Boolean);
    if (need.length && need.every((c) => mine.has(c))) return dir;
  }
  return null;
}

function decls(body) {
  const out = {};
  for (const part of splitTop(body, ';')) {
    const i = part.indexOf(':');
    if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).replace(/!important/, '').trim();
  }
  return out;
}

// Splits on a separator outside parentheses and quotes.
function splitTop(text, sep) {
  const out = [];
  let depth = 0, quote = null, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote && text[i - 1] !== '\\') quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === sep && depth === 0) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start));
  return out.filter((s) => s.trim());
}

// Minimal CSS reader: style rules, @media/@supports blocks (recursed), other at-rules kept verbatim.
function parse(css, pos, nested = false) {
  const nodes = [];
  while (pos.i < css.length) {
    while (pos.i < css.length && /\s/.test(css[pos.i])) pos.i++;
    if (css.startsWith('/*', pos.i)) { const end = css.indexOf('*/', pos.i + 2); nodes.push({ raw: css.slice(pos.i, end + 2) }); pos.i = end + 2; continue; }
    if (css[pos.i] === '}') { pos.i++; if (nested) return nodes; continue; }
    const start = pos.i;
    const stop = scanTo(css, pos.i, '{;');
    if (stop < 0) { nodes.push({ raw: css.slice(start) }); break; }
    const prelude = css.slice(start, stop).trim();
    if (css[stop] === ';') { nodes.push({ raw: css.slice(start, stop + 1) }); pos.i = stop + 1; continue; }
    pos.i = stop + 1;
    if (/^@(media|supports)/.test(prelude)) {
      nodes.push({ prelude, children: parse(css, pos, true) });
    } else if (prelude.startsWith('@')) {
      const end = matchBrace(css, stop);
      nodes.push({ raw: css.slice(start, end + 1) });
      pos.i = end + 1;
    } else {
      const end = scanTo(css, pos.i, '}');
      nodes.push({ sel: prelude, body: css.slice(pos.i, end) });
      pos.i = end + 1;
    }
  }
  return nodes;
}
function scanTo(css, i, chars) {
  let quote = null, depth = 0;
  for (; i < css.length; i++) {
    const c = css[i];
    if (quote) { if (c === quote && css[i - 1] !== '\\') quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (depth === 0 && chars.includes(c)) return i;
  }
  return -1;
}
function matchBrace(css, open) {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return i;
  }
  return css.length - 1;
}
function walk(nodes, fn) {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.children) walk(n.children, fn);
    else if (n.sel !== undefined) fn(n, nodes, i);
  }
}
function serialize(nodes) {
  return nodes.map((n) => n.raw !== undefined ? n.raw
    : n.children ? n.prelude + '{' + serialize(n.children) + '}'
    : n.sel + '{' + n.body + '}').join('');
}
