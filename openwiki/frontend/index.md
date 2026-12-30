# Files

- [App shell, state and polling](app-shell-state-and-polling.md) - How the Svelte 5 dashboard boots on the frame, manages shared reactive state and settings, polls each feed only while something needs it, handles idle, slideshow and demo mode, and exposes the pause, base-URL and slide-limit seams the TV platform layer relies on.
- [Views, components and design system](views-components-and-design-system.md) - The dashboard's tab views and shared components, its flat iOS-widget design tokens with light and dark palettes, the generated Lucide icon set, and the styling floor every style must respect on the frame's WebView 106 and on the TV's Chromium 76 — including the build-time CSS lowering and the component hooks the TV remote focuses.
