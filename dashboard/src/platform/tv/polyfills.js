// Built-ins the TV's Chromium 76 lacks but the bundle calls (syntax is lowered at build time).
// Svelte's runtime uses String.prototype.replaceAll (Chromium 85) whenever it creates a template.
if (!String.prototype.replaceAll) {
  Object.defineProperty(String.prototype, 'replaceAll', {
    configurable: true,
    writable: true,
    value(search, replacement) {
      if (search instanceof RegExp) {
        if (!search.global) throw new TypeError('replaceAll must be called with a global RegExp');
        return this.replace(search, replacement);
      }
      return this.split(String(search)).join(typeof replacement === 'function' ? replacement(String(search)) : String(replacement));
    },
  });
}
