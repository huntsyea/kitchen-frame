# Files

- [Worker routing, auth and caching](routing-auth-and-caching.md) - How the Cloudflare Worker entry point serves the page and static assets from the Vite build, splits DASHBOARD_KEY and AGENT_TOKEN authority, dispatches every /api route to a feed module or the MessageRoom Durable Object, sets cache headers, caches feed payloads in KV, and refreshes the calendar from a cron trigger.
