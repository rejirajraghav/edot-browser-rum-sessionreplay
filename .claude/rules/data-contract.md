# Data contract — do not rename these fields

## Replay log records (scope: `elastic-rrweb`, index: `logs-rum.replay-default`)

Every rrweb event becomes one or more OTel LogRecords with these attributes:

| Attribute | Type | Description |
|-----------|------|-------------|
| `rr-web.event` | long | Monotonic counter — primary sort key |
| `rr-web.offset` | long | Same as `rr-web.event` |
| `rr-web.chunk` | short | 1-based chunk index |
| `rr-web.total-chunks` | short | Total chunks for this event |
| `rrweb.type` | byte | rrweb EventType (0=DomContentLoaded, 2=FullSnapshot, 3=Incremental…) |
| `rrweb.packed` | byte | 1 if body uses rrweb pack(), 0 if raw JSON |
| `session.id` | keyword | Session UUID |
| `rum.sessionId` | keyword | Same value — on LoggerProvider resource |
| `page.url` | keyword | `window.location.href` at emit time |
| `page.url.path` | keyword | `window.location.pathname` at emit time |
| `user.id` | keyword | Set only when `setUser()` has been called |
| `user.email` | keyword | Set only when `setUser()` has been called |
| `user.name` | keyword | Set only when `setUser()` has been called |

`body` = `JSON.stringify(event)` or `pack(event)` string. LogsDB stores it automatically.

## Collector routing

Route on instrumentation scope name — not on attribute value:
```yaml
statement: route() where instrumentation_scope.name == "elastic-rrweb"
```
**Do not** use `IsMatch(attributes["rr-web.event"], ".*")` —
`rr-web.event` is an integer; OTTL `IsMatch` requires a string and
silently fails, routing replay events to the wrong pipeline.
