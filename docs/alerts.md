# Alerts

Alerts is an inbox for messages from your other tools: monitoring, CI, uptime checks, scripts. Alerts appear in the
sidebar's **Alerts** row, which shows a badge with the unread count. The Alerts page lists them newest first. Click an
alert to open its details and mark it read. You can filter by **All**, **Unread** or **Critical**, mark everything read,
and send yourself a test alert. The **Rules** tab decides what happens to each new alert.

## Storage

Alerts and rules are stored in `alerts.json` in the server's data folder (`OMB_DATA_DIR`, `~/.openmausbot` by default).
The server writes the whole file atomically (temporary file, fsync, rename) on every change. It keeps the newest 5,000
alerts and drops older ones.

## Sending alerts from other tools

The ingest route is off by default. To turn it on, start the server with a shared secret:

```sh
export OMB_ALERTS_INGEST_TOKEN="replace-with-a-long-random-secret"   # e.g. openssl rand -hex 32
```

Then send alerts to it:

```sh
curl -X POST http://127.0.0.1:8799/api/alerts/ingest \
  -H "Authorization: Bearer $OMB_ALERTS_INGEST_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"source":"grafana","severity":"critical","title":"API error rate above 5%","body":"5xx on /checkout for 10 minutes","tags":["prod","api"]}'
```

| Field | Required | Notes |
|---|---|---|
| `source` | yes | Where the alert came from. Cut to 100 characters. |
| `severity` | yes | `info`, `warning` or `critical`. |
| `title` | yes | Cut to 200 characters. |
| `body` | no | Plain text, cut to 8,000 characters. |
| `tags` | no | Array of strings. The first 100 distinct tags are kept, each cut to 64 characters. |

Text that is too long is shortened, not refused, so you don't lose an alert because of its size. A request body over
128 KiB is refused.

| Answer | Meaning |
|---|---|
| `201 {"alert": {...}}` | Stored in the inbox. |
| `202 {"muted": true, "ruleId": "..."}` | A mute rule dropped it. Nothing was stored. |
| `400` | The body is not valid JSON or a field is wrong. |
| `401` | The `Authorization: Bearer` token is missing or wrong. |
| `404` | `OMB_ALERTS_INGEST_TOKEN` is not set, so the route is off. |
| `413` | The body is over 128 KiB. |

The token only works for this one route. It cannot read alerts or change rules.

## Rules

The server checks each new alert against the rules in list order. The **first enabled rule that matches** decides
what happens. If no rule matches, the alert goes to the inbox.

A rule matches when **every** condition it sets holds. A rule with no conditions matches every alert.

| Condition | Matches when |
|---|---|
| `source` | the alert's source is equal to it (case-insensitive) |
| `minSeverity` | the alert's severity is this or higher (`info` < `warning` < `critical`) |
| `textContains` | the title or body contains it (case-insensitive) |
| `tag` | one of the alert's tags is equal to it (case-insensitive) |

| Action | Effect |
|---|---|
| `inbox` | Store the alert in the inbox. |
| `mute` | Drop the alert. Ingest answers `202 {"muted": true}`. |
| `notify` | Store the alert and show a system notification on every open admin page of the app (if the browser or desktop allows notifications). |

When a rule matches, its id is saved on the alert as `ruleId`. Test alerts from the **Send test alert** button go
through the rules too.

## App API

These routes use the same sign-in as the rest of the app's `/api` (the session cookie or a paired device's
`omb_sess_` token, or the local-computer trust the app already uses). They need the **admin** scope. The ingest token
does not work for them.

| Method and path | What it does |
|---|---|
| `GET /api/alerts` | Lists alerts newest first, as `{alerts, unread}`. Query options: `unread=1`, `severity=critical` (or a comma list), `limit` (1 to 1000, default 200). |
| `POST /api/alerts` | Creates an alert from the app, with the same body and rules as ingest. |
| `POST /api/alerts/:id/read` | Marks one alert read. |
| `POST /api/alerts/read-all` | Marks every alert read. |
| `DELETE /api/alerts/:id` | Deletes one alert. |
| `GET /api/alert-rules` | Lists rules in order, as `{rules}`. |
| `POST /api/alert-rules` | Adds a rule at the end: `{name, enabled?, match: {source?, minSeverity?, textContains?, tag?}, action}`. |
| `PUT /api/alert-rules/:id` | Replaces a rule (same body). |
| `DELETE /api/alert-rules/:id` | Deletes a rule. |

Every change to the inbox sends an `alerts.changed` live frame (`{kind, unread, notify?}`) to admin pages, so the
sidebar badge updates without reloading.
