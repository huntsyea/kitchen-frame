# Files

- [Agent messages (live push)](agent-messages.md) - How AI agents post full-screen messages to the frame and how they arrive in about 0.1 s through a hibernating Cloudflare Durable Object (MessageRoom) and a WebSocket, including the socket lifecycle, dismissal, expiry, fallback polling, read-aloud through Home Assistant, and the TV app's differences.
- [Recipes (Explore, Saved, Groceries)](recipes.md) - The Recipes tab browses TheMealDB categories and random picks, stores saved recipes (from agents or Explore) in KV with copied photos, and sends a recipe's missing ingredients to the Todoist grocery list.
