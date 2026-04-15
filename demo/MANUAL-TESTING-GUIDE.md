# ElasticShop — Manual Testing Guide

A scenario-based guide for validating every RUM SDK capability through natural user flows. Each scenario tells you what to do, what gets generated, and exactly where to verify it.

---

## Before You Start

### Start the stack

```bash
cd demo/
make up         # starts all 5 services
# or:
docker compose up -d
```

| Service | URL | Purpose |
|---------|-----|---------|
| Frontend | http://localhost:3000 | Main app under test |
| Player | http://localhost:3003 | Session replay viewer |
| Catalog API | http://localhost:3001 | Products microservice |
| Orders API | http://localhost:3002 | Orders microservice |
| OTLP Collector | http://localhost:4321 | Receives browser telemetry |

### Environment check (do this first)

1. Open **http://localhost:3000** in Chrome (not Firefox — replay requires `navigator.webdriver = false`)
2. Look at the **top-right nav bar** — you should see a grey session ID pill like `3f8a21b4…`
   - If it shows `—`, the SDK failed to init. Open DevTools → Console and look for `[RUM] init failed`
3. Open **DevTools → Network tab**, filter by `v1/` — you should see POST requests to `localhost:4321` every few seconds
4. Open **http://localhost:3003** — the Player should load with a sessions list (may be empty on first run)

---

## Scenario 1 — Anonymous Shopper (Core Shopping Flow)

**Goal:** Verify that a complete anonymous purchase generates page views, cart actions, distributed traces, and an order span — all correlated to the same session.

**Duration:** ~4 minutes

### Steps

**1. Land on the home page**
- Open http://localhost:3000
- Note the session ID in the top-right badge — copy it (click the ⧉ icon)
- The RUM SDK emits: `page.view {page.name: 'home'}`

**2. Browse the product catalogue**
- Click **Browse Products** in the hero, or click **Products** in the nav
- Wait for the grid to load
- RUM emits: `page.view {page.name: 'products'}` + two fetch spans (`/api/products`, `/api/categories`) with `traceparent` headers injected

**3. Use the search box**
- Type `head` in the search box — you should see "Wireless Headphones" filtered
- Wait 1 second after you stop typing
- RUM emits: `product.search {search.query: 'head', search.results: 1, search.category_filter: 'all'}`

**4. Filter by category**
- Clear the search box, then use the **category dropdown** and select **Electronics**
- RUM emits: `product.filter {filter.category: 'electronics', filter.results: 4}`

**5. View product details**
- Click **Details** on **Wireless Headphones**
- A toast appears briefly
- RUM emits: `product.view {product.id: '...'}` + a fetch span to `/api/products/:id`

**6. Add two different products to the cart**
- Click **Add to Cart** on **Wireless Headphones** — toast confirms
- Click **Add to Cart** on **Coffee Maker**
- RUM emits: `cart.add_item` twice with `product.id`, `product.name`, `product.price`
- Cart badge in nav shows **2**

**7. Go to the cart**
- Click the **Cart** nav link or the cart badge
- RUM emits: `page.view {page.name: 'cart'}`
- Adjust quantity: click **+** on Headphones to make it 2

**8. Proceed to checkout**
- Click **Checkout →**
- RUM emits: `page.view {page.name: 'checkout'}`

**9. Fill the checkout form**
- Enter email: `anonymous@test.com`
- Enter card: `4111 1111 1111 1111` (this input is masked in replay)
- Enter CVV: `123` (password input — masked)
- Click **Place Order**

**10. Order confirmation**
- You see "✓ Order confirmed — #order-xxx"
- After 1.5 seconds, you are redirected to **My Orders**
- RUM emits: `order.placed {order.id: '...', order.total: ...}` + `orders.placed` counter increment
- A POST to `localhost:3002/api/orders` is traced end-to-end (browser → orders-service → catalog-service)

### What to verify

**In DevTools → Network tab:**
- Filter `v1/traces` — POST every few seconds to `localhost:4321`
- On the `/api/orders` POST, check Request Headers — `traceparent` should be present, e.g.:
  `traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`

**In the Player (http://localhost:3003):**
- Your session should appear within ~10 seconds
- Click Play — you should see the full replay of everything you just did
- The card/CVV inputs will appear as `****` — masking is working

**In Kibana (if wired):**
- Search `session.id:"<your-id>"` in Discover
- You should see traces from `elasticshop-frontend`, `catalog-service`, and `orders-service` all sharing the same `trace.id`

---

## Scenario 2 — Authenticated User Journey

**Goal:** Verify that `setUser()` tags all subsequent spans with `user.id`, `user.email`, `user.name`, and that those attributes survive SPA navigation.

**Duration:** ~3 minutes

### Steps

**1. Log in before browsing**
- Click **Login** in the top-right nav
- The modal pre-fills with: ID `user-123`, Email `demo@example.com`, Name `Demo User`
- Type something in the password field (it's masked in replay — test this)
- Click **Login**
- RUM emits: `user.login {user.id: 'user-123'}` + `setUser({id, email, name})`
- Nav now shows `👤 Demo User`

**2. Note user identity in the RUM panel**
- Open the floating **RUM panel** (bottom-right, click ▶ to expand)
- Click the **Session** tab
- You should see: `user.id: user-123`, `user.email: demo@example.com`

**3. Navigate across multiple pages**
- Click: Products → Cart → Checkout → Orders
- Every `page.view` span emitted during navigation will have `user.id`, `user.email`, `user.name` in its attributes (added by `PageContextSpanProcessor` via `_globalAttrs`)

**4. Add items and place a successful order**
- Go to Products, add **Running Shoes** and **Yoga Mat**
- Go to Checkout, your email is pre-filled from `currentUser.email`
- Click **Place Order**

**5. View order history**
- The orders list uses `userId=user-123` in the query: `GET /api/orders?userId=user-123`
- Your order appears with status `confirmed`

**6. Log out and check attribute removal**
- Click **Logout**
- Navigate to Products — this `page.view` span should have NO `user.*` attributes
- RUM emits: `user.logout {user.id: 'user-123'}` then `clearUser()`

### What to verify

- In Kibana/Discover: filter `user.id: "user-123"` — you see only spans emitted while logged in
- The `user.login` and `user.logout` spans bracket the session window exactly

---

## Scenario 3 — Error Scenarios and Error Sampling

**Goal:** Verify that JS errors, unhandled rejections, and failed payments are captured with breadcrumb context, and that error sampling retro-activates replay.

**Duration:** ~4 minutes

### Steps

**3a — Failed payment during checkout (most realistic error)**

1. Add any product to cart
2. Go to Checkout (do not fill email)
3. Click **💥 Simulate Failed Payment**
4. In app.js, this does:
   ```js
   sdk.addBreadcrumb('checkout', 'Payment initiated (will fail)');
   null.processPayment();  // TypeError
   sdk.recordException(err, {test.scenario: 'failed_payment'})
   ```
5. Error message appears: "Payment failed: Cannot read properties of null"
6. RUM emits: error span with `test.scenario: 'failed_payment'`, `breadcrumbs: [...]`

**3b — JS error with breadcrumb trail (Test Lab)**

1. Navigate to **Test Lab** (click the Lab link in nav)
2. In the **Breadcrumbs** card, click **Add Breadcrumb** three times (each click adds one entry to the 50-entry ring buffer)
3. Then click **Error with Trail** in the **Error Tracking** card
4. This fires:
   ```js
   addBreadcrumb('test', 'Step 1 — page visited')
   addBreadcrumb('test', 'Step 2 — button clicked')
   addBreadcrumb('test', 'Step 3 — about to error')
   undefined.badAccess()  // TypeError
   recordException(err, {test.scenario: 'error_with_breadcrumbs'})
   ```
5. The error span carries `breadcrumbs` as a JSON string with 5+ entries

**3c — Unhandled Promise rejection**

1. In the **Error Tracking** card, click **Unhandled Rejection**
2. This fires: `Promise.reject(new Error('Unhandled rejection…'))`
3. The `window.unhandledrejection` listener in error-utils.js captures it
4. Open DevTools Console — you'll see the error + "captured by RUM" message

**3d — Console error**

1. In the **Console Capture** card, click **console.error**
2. The SDK's `startConsoleCapture` wraps `console.error` — the call goes to the original (DevTools still shows it) AND emits an OTel LogRecord with `severityNumber: 17`
3. Click **console.warn** — `severityNumber: 13`
4. Click **console.info** — `severityNumber: 9`

### What to verify

**In Kibana → Discover → `logs-generic.otel-default`:**
- Filter: `instrumentation_scope.name: "elastic.rum.console"` and `severity_number: 17`
- You should see the console.error log record with body matching the string

**In Kibana → Discover → `traces-generic.otel-default`:**
- Filter: `attributes.test.scenario: "error_with_breadcrumbs"`
- Find the error span, look at `attributes.breadcrumbs` — it should be a JSON array with 5 entries (3 from the trail + 2 from earlier Add Breadcrumb clicks)

**Error sampling verification:**
- With `errorSamplingRate: 100` (default), ALL sessions that hit an error get replay captured, even those not in the base sample
- Go to the Player (localhost:3003), find your session, and play it — the error moment should be visible in the recording with the DOM state before the error visible

---

## Scenario 4 — Distributed Trace Walkthrough

**Goal:** Trace a single user action (place order) across three services: browser → orders-service → catalog-service.

**Duration:** ~3 minutes

### Steps

**1. Set up DevTools first**
- Open DevTools → Network tab
- Filter by `otlp` or `v1/`
- Also open a second filter for `orders` to watch the API call

**2. Place an order**
- Login (so the order has a userId for filtering)
- Add any in-stock product to cart
- Go to Checkout, click **Place Order**

**3. Watch the network calls in sequence:**
```
Browser                    Catalog-Service              Orders-Service
   |                             |                            |
   |--POST /api/orders --------->|                            |
   |   traceparent: 00-TRACE_ID-SPAN_A-01                    |
   |                             |--GET /api/products/:id --->|
   |                             |   traceparent: 00-TRACE_ID-SPAN_B-01
   |                             |<--200 {product}-----------|
   |<--200 {order}---------------|                            |
```

4. In the Network tab, click the POST to `/api/orders`, check Request Headers — copy the `traceparent` value
5. Extract the **trace ID** (second segment of the traceparent: `00-<traceId>-<spanId>-01`)

**4. Find the trace in Kibana**
- Kibana → APM or Discover
- Search: `trace.id: "<traceId>"`
- You should see 3 spans:
  - `POST /api/orders` (browser fetch span, scope `@opentelemetry/instrumentation-fetch`)
  - `orders.create` (orders-service, Node.js EDOT)
  - `GET /api/products/:id` or a DB call (catalog-service, Node.js EDOT)
- All three share the same `trace.id` — this is end-to-end distributed tracing

### What to verify

- The browser fetch span has `traceparent` as both a request header (seen in DevTools) and `url.full` attribute
- The `orders.create` span in orders-service has `order.total`, `order.item_count`, `order.user_id`
- Parent-child relationship: browser span → orders span → catalog span

---

## Scenario 5 — Privacy and PII Masking Verification

**Goal:** Prove that sensitive inputs (card numbers, passwords, email) never appear as plaintext in the replay recording.

**Duration:** ~3 minutes

### Steps

**5a — Card and CVV masking in checkout**

1. Add any product to cart, go to Checkout
2. Type a realistic card number: `4111 1111 1111 1111`
3. Type a CVV: `999`
4. Type an email: `myrealemail@company.com`
5. **Do NOT place the order** — just leave the form filled

**5b — Password masking in login**

1. Click **Login** in the nav
2. In the Password field, type: `supersecretpassword123`
3. Click **Cancel** (don't actually login)

**5c — Test Lab privacy panel**

1. Go to **Test Lab**
2. Scroll to the **Privacy & Masking** card
3. Type anything in the Password input and Email input
4. The `rum-block` div should appear in replay as an empty grey box
5. The `rum-ignore` div — changes to it won't produce any rrweb incremental snapshot events

**5d — Verify in the Player**

1. Wait 10-15 seconds, then open **http://localhost:3003**
2. Find your session (look for the most recent timestamp)
3. Click **Play**
4. Scrub to the checkout section — card and CVV inputs should show as `****` or `•••`
5. Scrub to the login modal — the password field should be masked

### What to verify

**In the Player replay:**
- Text inputs where you typed card/CVV/email: visible as asterisks
- `rum-block` div: appears as an empty rectangle, no content
- Normal text on the page: fully visible and readable (not using `maskAllText`)

**In Kibana → `logs-rum.replay-default`:**
- Find a log record with `rrweb.type: 3` (IncrementalSnapshot for a mutation)
- Parse the `body` field — for masked inputs, the value in the rrweb event should be `*****...` not the real text

---

## Scenario 6 — SPA Navigation and Route Tracking

**Goal:** Verify that every `history.pushState` produces a `navigation.route_change` span.

**Duration:** ~2 minutes

### Steps

1. Open DevTools → Console
2. Navigate through the app by clicking nav links in sequence:
   - Home → Products → Cart → Checkout → Orders → Lab → Home
3. Each nav link click calls `navigate(path)` → `history.pushState({}, '', path)` → `startRouteTracking` emits a span

4. Go to **Test Lab → Route Tracking card**
5. Click **Hash Change** — this fires `window.location.hash = '#section-xxxx'`
6. The `popstate` / `hashchange` listeners in `route-tracker.js` emit `navigation.route_change` with `navigation.type: 'hashchange'`

7. Click **→ Products** and **→ Cart** buttons — these call `navigate()` directly

### What to verify

**In Kibana → `traces-generic.otel-default`:**
- Filter: `span.name: "navigation.route_change"`
- You should see one span per navigation
- Each has: `page.url`, `page.url.path: '/products'` (or whatever the target was), `navigation.type: 'pushstate'` or `'hashchange'`

---

## Scenario 7 — Network Failure and Slow Requests

**Goal:** Verify that failed/slow network calls produce spans with error status and the correct timing.

**Duration:** ~2 minutes

### Steps

**7a — Slow API (3-second response)**

1. Go to **Test Lab → Network Traces card**
2. Click **Slow API (3s)**
3. The button calls: `fetch('http://localhost:3001/api/products/slow/simulate')`
4. The catalog-service sleeps 3 seconds before responding
5. The fetch span duration should be ~3000ms

**7b — Network Error 500**

1. Click **Network Error 500**
2. Calls: `fetch('http://localhost:3001/api/products/error/simulate')`
3. Catalog-service responds with HTTP 500
4. The fetch span has `http.response.status_code: 500`
5. `sdk.recordException` is called: `{test.scenario: 'network_error'}`

**7c — Parallel requests**

1. Click **Parallel Fetch ×3**
2. Three concurrent fetches fire:
   - `/api/products` (catalog)
   - `/api/categories` (catalog)
   - `/api/orders?userId=guest` (orders)
3. All three spans share no parent-child relationship (they start at the same time)
4. All three have `traceparent` headers

**7d — XHR vs Fetch comparison**

1. Click **Fetch Products** (uses `fetch()`)
2. Click **XHR Request** (uses `XMLHttpRequest`)
3. In Kibana, compare the two spans:
   - Fetch span: scope `@opentelemetry/instrumentation-fetch`
   - XHR span: scope `@opentelemetry/instrumentation-xml-http-request`

### What to verify

**In Kibana → `traces-generic.otel-default`:**
- Slow API span: `duration > 3000ms`
- Error 500 span: `http.response.status_code: 500`, `span.status.code: ERROR`
- Parallel fetch: 3 spans all starting within ~10ms of each other
- Fetch vs XHR: different `instrumentation_scope.name`

---

## Scenario 8 — Session Lifecycle and Flush

**Goal:** Verify that telemetry is not lost when the user switches tabs or closes the page.

**Duration:** ~2 minutes

### Steps

**8a — Tab switch (visibilitychange)**

1. Add a product to cart on the Products page
2. Immediately **switch to a different browser tab** (Cmd+Tab on Mac)
3. The `visibilitychange` listener fires when `document.hidden === true` → calls `forceFlush()`
4. Switch back to ElasticShop
5. Wait 5 seconds, then check the Player — the product add should be in the session

**8b — Manual force flush**

1. Go to **Test Lab → Lifecycle Handlers card**
2. Click **Force Flush Now**
3. This calls `sdk.forceFlush()` which triggers immediate export of any batched telemetry
4. Watch DevTools Network — you should see POST requests to `/v1/traces`, `/v1/logs`, `/v1/metrics` fire immediately

**8c — Replay pause and resume**

1. Go to **Test Lab → Session Replay card**
2. Click **Pause Recording**
   - `sdk.pauseReplay()` sets `_live = false`
   - rrweb continues running but events go into the 200-event buffer instead of being exported
3. Interact with the page (click around, navigate)
4. Click **Resume Recording**
   - `sdk.resumeReplay()` sets `_live = true` and calls `takeFullSnapshot()`
   - A new FullSnapshot is emitted so the player has a fresh DOM baseline for the resumed segment

### What to verify

- After tab switch, DevTools Network shows the OTLP POST fires immediately (not waiting for the batch interval)
- After Pause → interactions → Resume: in the Player, the paused period shows no events, then a new FullSnapshot appears

---

## Scenario 9 — Custom Metrics API

**Goal:** Verify that `addAction`, `incrementCounter`, and `recordMetric` produce correct OTel signals.

**Duration:** ~2 minutes

### Steps

1. Go to **Test Lab → Custom Actions card**
2. Click **Add Action** 3 times
   - Each click: `sdk.addAction('custom.demo_action', {test.value: <random>, test.ts: <timestamp>})`
   - Produces 3 zero-duration INTERNAL spans
3. Click **Increment Counter** 5 times
   - Each click: `sdk.incrementCounter('demo.clicks')`
   - Increments an OTel Counter — exported to `/v1/metrics`
4. Click **Record Metric** 3 times
   - Each click: `sdk.recordMetric('demo.response_time', <random 50–550>)`
   - Records on an UpDownCounter with a random value

### What to verify

**In Kibana → `metrics-generic.otel-default`:**
- Filter: `data_stream.dataset: "generic.otel"` + `metricset.name: "demo.clicks"`
- The cumulative value should match how many times you clicked

**In Kibana → `traces-generic.otel-default`:**
- Filter: `span.name: "custom.demo_action"`
- 3 spans, each with `attributes.test.value` as a 4-decimal float

---

## Scenario 10 — Full Lab Coverage (Module Checklist)

**Goal:** Light up all 10 Test Lab modules in a single pass. Use the **Session Event Log** at the bottom of the Lab page as a live record.

**Duration:** ~5 minutes

1. Navigate to **Test Lab**
2. Work through each card systematically, clicking every button:

| Card | Buttons | Status indicator |
|------|---------|-----------------|
| 💥 Error Tracking | JS Error, Unhandled Rejection, Failed Checkout | Goes green after 1st click |
| 🔴 Console Capture | console.error, console.warn, console.info | |
| 📡 Network Traces | Fetch Products, Slow API, Error 500, XHR, Parallel | |
| 🎬 Session Replay | Pause, Resume | |
| 👤 User Identity | Set Demo User, Set PII User, Clear User | |
| 🎯 Custom Actions | Add Action, Increment Counter, Record Metric | |
| 🗺️ Route Tracking | → Products, → Cart, Hash Change | |
| 🍞 Breadcrumbs | Add Breadcrumb (×3), Show Breadcrumbs, Error with Trail | |
| 🔒 Privacy | Type in both inputs | Visual check only |
| ♻️ Lifecycle | Force Flush Now | |

3. After all 10 cards are green, return to **Home** — all 6 feature cards on the home page should show `✓ tested` badges

---

## Scenario 11 — Session Replay Player Walkthrough

**Goal:** Use the Player app to find, inspect, and play back a session.

**Duration:** ~3 minutes

### Steps

1. Open **http://localhost:3003** in a new tab
2. You should see a sessions table with columns: Session ID, User, Start Time, End Time, Play
3. Find your session (most recent row, or match the session ID from the nav badge)
4. Note the **pages navigation** column — it shows each route you visited
5. Look for **error indicators** (red highlights) on sessions where you triggered errors
6. Click **Play** on your session
7. In the Player view:
   - Left pane: session metadata (session.id, user.id, start/end time, pages visited, errors, traces)
   - Right pane: rrweb replay canvas — the actual recording
   - Errors appear highlighted in red in the timeline
   - Click an error timestamp to jump to that moment in the replay

### What errors look like in the Player

- Red dot on the timeline scrubber
- Error detail panel shows: error message, stack trace, `test.scenario` attribute
- The replay pauses 1 second before the error so you can see the DOM state that preceded it

---

## Quick Reference — What Each Flow Generates

| Flow | Traces | Logs | Metrics | Replay |
|------|--------|------|---------|--------|
| Page load | `document.load`, resource spans | — | LCP, FCP, TTFB | FullSnapshot |
| Navigation | `navigation.route_change` | — | — | Incremental |
| Search/filter | `product.search`, `product.filter` | — | — | Incremental |
| Add to cart | `cart.add_item` | — | — | Incremental |
| Fetch request | Fetch/XHR spans | — | — | Incremental |
| Place order | `order.placed` + fetch span | — | `orders.placed` counter | Incremental |
| JS error | Error span with exception event | — | — | Incremental |
| console.error | — | LogRecord (severity 17) | — | Incremental |
| Login | `user.login` span | — | — | FullSnapshot on resume |
| Tab switch | — | — | — | forceFlush fires |
| Force flush | — | — | — | All buffers exported |

---

## Common Problems

| Symptom | Cause | Fix |
|---------|-------|-----|
| No session in Player after 30s | OTLP collector not forwarding to ES | Check `docker compose logs otel-collector` for ES connection errors |
| Replay shows blank screen | `navigator.webdriver=true` (synthetics guard) | Use a regular Chrome window, not Playwright-driven |
| No `traceparent` on orders POST | `tracePropagationTargets` doesn't match | Check that `localhost:3002` is in the targets list in `app.js` line 27 |
| Card numbers visible in replay | `maskAllInputs` not active | Verify the SDK init at top of `app.js` has `privacy: {maskAllInputs: true}` |
| Player shows 0 sessions | Index not created yet | Place at least one order and wait 15s, or check ES API key has write permissions |
| Session ID changes between pages | `sessionStorage` cleared | Don't use Incognito mode — `sessionStorage` persists across SPA navigations but not across tabs |
