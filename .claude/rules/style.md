# Coding style

Read `lib/sdk.js` before writing anything. Match it exactly.

**Header** — every new file opens with:
```
/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */
```

**Prettier:** single quotes, 4-space indent, `semi: true`,
`trailingComma: 'es5'`, `printWidth: 80`, `bracketSpacing: false`

**Imports:** always named braces; multi-line when 3+ names from one package

**Logging:** `diag` from `@opentelemetry/api` only — never raw `console.*`

**State:** module-level `let`/`const`; no classes unless OTel interface requires one

**Guards:** one boolean at module top prevents double-init (like `sdkStarted` in `sdk.js`)

**Structure:** exports → `// -- helper functions` separator → private helpers

**Comments:** `// NOTE:` for caveats, `// TODO:` for deferred work
