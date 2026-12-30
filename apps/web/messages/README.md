# Interface text

- `en.json` is the source. Every key must exist in every locale file (`pnpm --filter @foroz/web check:messages`).
- `fa-AF.json` (Dari) and `ps.json` (Pashto) are **drafts written without a native-speaker review**. They exist so right-to-left layout can be built and tested with real text. Have a fluent speaker review them before any participant sees them.
- Never hard-code interface text in components: add a key here.
