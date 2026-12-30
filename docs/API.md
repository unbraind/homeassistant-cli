# Home Assistant CLI - Complete API Reference

## Overview

This document provides a comprehensive reference for Home Assistant CLI commands and their options. The CLI provides broad REST API coverage with agent/LLM-optimized features.

## Global Options

These options can be used with any command and are shown in `hassio <command> --help`:

| Option | Environment Variable | Description | Default |
|--------|---------------------|-------------|---------|
| `-u, --url <url>` | `HASSIO_URL` | Home Assistant URL | From config |
| `-t, --token <token>` | `HASSIO_TOKEN` | Long-lived access token | From config |
| `-f, --format <format>` | `HASSIO_FORMAT` | Output format | `toon` |
| `--timeout <ms>` | `HASSIO_TIMEOUT` | Request timeout (ms) | `30000` |
| `--read-only` | `HASSIO_READONLY` | Block state-changing API calls | `false` |
| `-c, --config <path>` | `HASSIO_CONFIG` | Settings file path | `~/.hassio-cli/settings.json` |

**Configuration Priority:**
1. CLI options (highest priority)
2. Environment variables
3. Config files (lowest priority): `settings.json` + `auth.json`

## Output Formats

### TOON (Default) - Token-Efficient

TOON (Token-Oriented Object Notation) provides ~40% token reduction vs JSON:

```
states[1]{entity_id,state,last_changed,attributes{brightness}}:
  light.living_room,on,"2024-01-01T00:00:00Z",255
```

### Other Formats

- `json` - Pretty-printed JSON
- `json-compact` - Minified JSON
- `yaml` - YAML format
- `table` - ASCII table format
- `markdown` - Markdown table format

## Core API Commands

### Status & Configuration

#### `status`
Check if the Home Assistant API is running.

```bash
hassio status
# Output: message: API running.
```

#### `config`
Get the current Home Assistant configuration.

```bash
hassio config
```

Returns: components, config_dir, elevation, latitude, location_name, longitude, time_zone, unit_system, version

#### `components`
Get list of loaded components.

```bash
hassio components
hassio components --count
```

#### `events`
Get list of available events and their listener counts.

```bash
hassio events
hassio events --count
```

#### `services`
Get list of available services organized by domain.

```bash
hassio services
hassio services --domain light
hassio services --service turn_on
hassio services --count
hassio services --flat
hassio services --schema
```

Options:
- `-d, --domain <domain>`: filter by domain.
- `-s, --service <name>`: filter by service name.
- `--count`: show domain + service counts only.
- `--flat`: flatten to one row per `{domain, service}` including `field_count` and `has_response`.
- `--schema`: normalize service definitions into agent-friendly rows with `required_fields` and `optional_fields`.

## State Management

#### `states`
Get entity states.

```bash
# All states
hassio states
hassio states --count
hassio states --limit 25

# Specific entity
hassio states light.living_room
```

#### `set-state`
Set or update an entity state.

```bash
hassio set-state <entity-id> <state> [-a, --attributes <json>]

# Example
hassio set-state sensor.my_sensor 42 -a '{"unit":"°C"}'
```

#### `delete-state`
Delete an entity state.

```bash
hassio delete-state <entity-id>
```

## Service Calls

#### `call-service`
Plan or execute a Home Assistant service action. The command reads the live
service definition before execution, detects whether response data is required,
and emits one stable envelope for REST and WebSocket transports.

```bash
hassio call-service <domain> <service> [options]

Options:
  -e, --entity-id <ids>       Comma-separated entity target IDs
  --device-id <ids>           Comma-separated device target IDs
  --area-id <ids>             Comma-separated area target IDs
  --floor-id <ids>            Comma-separated floor target IDs
  --label-id <ids>            Comma-separated label target IDs
  --target <json>             Target object; selector flags override matching keys
  -d, --data <json>           Service data object
  --data-file <path>          Read service data from JSON; --data takes precedence
  --transport <transport>     rest (default) or websocket
  --response <mode>           auto (default), always, or never
  -r, --return-response       Legacy alias for --response always
  --validate-input            Validate against the live service definition
  --strict-input              Fail on unknown service-data fields
  --dry-run                   Print a validated plan without executing

# Examples
hassio call-service light turn_on -e light.living_room
hassio call-service light turn_on --area-id kitchen -d '{"brightness":200}'
hassio call-service light turn_on --target '{"label_id":["evening"]}' --dry-run --strict-input
hassio call-service weather get_forecasts -e weather.home -d '{"type":"daily"}'
hassio call-service light turn_on --transport websocket --device-id device-id --response never
```

`--response auto` requests response data only when the live definition marks it
as required. `--response never` rejects a required-response action before
execution. Dry runs remain available in read-only mode, but are marked
`executable: false`.

Successful executions use this format-independent contract:

```json
{
  "operation": "service_action",
  "transport": "rest",
  "domain": "weather",
  "service": "get_forecasts",
  "response_capability": "required",
  "response_requested": true,
  "changed_state_count": 0,
  "changed_states": [],
  "context": null,
  "service_response": {}
}
```

REST responses populate `changed_states`; WebSocket responses populate
`context`. Both expose action response data as `service_response`, so consumers
do not need transport-specific parsers.

#### `fire-event`
Fire a Home Assistant event.

```bash
hassio fire-event <event-type> [-d, --data <json>]

# Example
hassio fire-event MY_EVENT -d '{"action":"test"}'
```

#### `render-template`
Render a Home Assistant Jinja2 template.

```bash
hassio render-template <template> [-f, --file <path>]

# Examples
hassio render-template "{{ states('sensor.temperature') }}"
hassio render-template "" -f template.jinja
```

#### `handle-intent`
Handle a Home Assistant intent.

```bash
hassio handle-intent <name> [-d, --data <json>]

# Example
hassio handle-intent SetTimer -d '{"seconds":"30"}'
```

#### `check-config`
Validate Home Assistant configuration.

```bash
hassio check-config
```

## History & Logs

#### `history`
Get state history for entities.

```bash
hassio history -e <entities> [options]

Required:
  -e, --entity-id <entities>  Entity ID(s), comma-separated

Options:
  -s, --start-time <timestamp>  Start time (ISO format)
  -t, --end-time <timestamp>    End time (ISO format)
  -m, --minimal-response        Minimal response format
  --no-attributes               Exclude attributes
  --significant-only            Only significant changes

# Examples
hassio history -e sensor.temperature
hassio history -e sensor.temp1,sensor.temp2 -s "2024-01-01T00:00:00Z" -t "2024-01-07T00:00:00Z"
hassio history -e sensor.temperature -m --no-attributes
```

#### `logbook`
Get logbook entries.

```bash
hassio logbook [options]

Options:
  -e, --entity-id <entity>    Filter by entity
  -s, --start-time <timestamp>  Start time
  -t, --end-time <timestamp>    End time
```

#### `error-log`
Get the Home Assistant error log.

```bash
hassio error-log
```

## Calendar & Media

#### `calendars`
Get list of calendar entities.

```bash
hassio calendars
```

#### `calendar-events`
Get events from a calendar.

```bash
hassio calendar-events <entity-id> -s <start> -e <end>

Required:
  -s, --start <datetime>  Start datetime (ISO format)
  -e, --end <datetime>    End datetime (ISO format)

# Example
hassio calendar-events calendar.home -s "2024-01-01T00:00:00Z" -e "2024-01-31T23:59:59Z"
```

#### `camera`
Get camera image.

```bash
hassio camera <entity-id> [-o, --output <file>]

# Examples
hassio camera camera.front_door -o snapshot.jpg
hassio camera camera.front_door | convert - -resize 50% small.jpg
```

#### `media`

Browse, search, and resolve media through Home Assistant's read-only WebSocket
contracts. Every subcommand supports the global output formats, including TOON
by default.

```bash
hassio media browse [options]
hassio media search <query> [options]
hassio media resolve <media-content-id> [--metadata-only]
```

Browse and search options:

- `--entity-id <id>` selects `media_player/browse_media` or
  `media_player/search_media`; without it, the shared `media_source/*` contract
  is used.
- `--media-content-id <id>` selects a source or player node.
- `--media-content-type <type>` is player-only and must be supplied together
  with `--media-content-id`.
- `--media-class <classes>` filters search results by current Home Assistant
  media classes such as `artist,album,track`.
- `--limit <n>` accepts a positive safe integer and defaults to 50.
- `--count` omits media rows and returns only `{ scope, count }`.

Detailed browse output is `{ scope, count, media }`, with only the first
`--limit` immediate children retained. Search output is
`{ scope, count, results }`, bounded in the same way. `count` reports the total
rows returned by Home Assistant before the CLI projection is sliced.

```bash
hassio media browse --count
hassio media browse --media-content-id "media-source://provider/root" --limit 20
hassio media browse --entity-id media_player.living_room --count
hassio media search "ambient" --media-class artist,album --limit 10
hassio media search "news" --entity-id media_player.living_room --count
hassio media resolve "media-source://provider/item" --metadata-only
```

`media_source/search_media` is the newest media-source search contract in
current Home Assistant Core development. Servers that do not register it return
their normal `unknown_command` error; the CLI does not disguise that capability
boundary. `media_player/search_media` requires a player whose integration
advertises `SEARCH_MEDIA`.

Resolve output can contain a short-lived authenticated URL. Treat it as a
credential and never persist it in logs, prompts, PM items, or source control.
Use `--metadata-only` to return only `{ scope, resolved, mime_type }`.

## Settings Commands

#### `settings wizard`
Interactive setup wizard.

```bash
hassio settings wizard [--skip-test]
hassio settings setup [--skip-test]
hassio settings wizard --non-interactive --ha-url <url> --ha-token <token> [options]
hassio settings wizard --non-interactive --ha-url <url> --ha-token <token> --config-read-only true
```

Guides through URL, token, output format, and connection testing.
If `gh` is installed/authenticated and the repo is not starred yet, prompts to star `https://github.com/unbraind/homeassistant-cli`.
Use `--non-interactive` for agent/CI setup to avoid prompts.
Use `--config-read-only true|false` to save the safety setting; the global
boolean `--read-only` flag applies only to the current invocation.
Non-interactive mode writes exactly one receipt through the requested global
formatter. The receipt contains `setup`, secure settings/auth/data paths,
`defaults`, a connection status, and `next_command`; it never contains the token,
URL, or Home Assistant location. A failed connection leaves the saved files in
place and reports a generic failure inside the same receipt, while configuration
validation failures return `{setup: "failed", error}` in the selected format.

#### `capabilities`
Probe and cache runtime capabilities for this Home Assistant instance.

```bash
hassio capabilities
hassio capabilities --count
hassio capabilities --refresh
hassio capabilities --api-matrix
hassio capabilities --agent-plan
hassio capabilities --agent-profile
hassio capabilities --agent-context
hassio capabilities --agent-context --redact-private
```

Options:
- `--refresh`: ignore cache and re-probe live endpoints.
- `--ttl <seconds>`: cache freshness window (default `900`).
- `--count`: compact capability/count summary for quick health checks.
- `--api-matrix`: run a live endpoint probe matrix with `cli_commands` mapping and recommendations.
- `--agent-plan`: emit recommended and avoided commands for orchestration.
- `--agent-profile`: emit a structured execution profile with preferred output mode, fast-path command set, and streaming readiness.
- `--agent-context`: emit one merged payload (`summary`, `plan`, `profile`, `suggested_sequence`).
- `--redact-private`: redact private report fields for safe sharing (`api.location` -> `[REDACTED]`).

#### `settings init`
Initialize from environment variables.

```bash
hassio settings init
```

Reads from: `HASSIO_URL`, `HASSIO_TOKEN`, `HASSIO_FORMAT`, `HASSIO_TIMEOUT`, `HASSIO_READONLY`
Also respects `HASSIO_CONFIG` for custom config file path.

#### `settings validate`
Validate configuration and test connection.

```bash
hassio settings validate
```

#### `settings doctor`
Run machine-readable diagnostics for agent/automation workflows.

```bash
hassio settings doctor
hassio settings doctor --skip-supervisor
hassio settings doctor --skip-format-validation
```

Returns API health/version/location/entity count, config file paths, runtime validation metadata, output-format validation (`toon`, `json`, `json-compact`, `yaml`, `table`, `markdown`), and a supervisor capability probe.

#### `settings set`
Set configuration options.

```bash
hassio settings set [options]

Options:
  --ha-url <url>             Home Assistant URL
  --ha-token <token>         Long-lived access token
  --default-format <format>  Output format (toon, json, json-compact, yaml, table, markdown)
  --default-timeout <ms>     Request timeout

# Example
hassio settings set --ha-url "http://192.168.1.100:8123" --ha-token "xyz"
hassio settings set --default-format json
hassio settings set --default-timeout 60000
hassio settings set --read-only true
```

#### `settings get`
View current configuration (token masked by default).

```bash
hassio settings get [options]

Options:
  --show-token       Show the full token (use with caution)
  --include-runtime  Include full runtime metadata from data.json
  --runtime-summary  Include only runtime metadata summary (default)

# Example
hassio settings get
hassio settings get --show-token
hassio settings get --include-runtime
```

#### `settings path`
Show settings/auth/data file paths.

```bash
hassio settings path
```

#### `settings reset`
Reset all configuration (clear saved settings).

```bash
hassio settings reset [options]

Options:
  --force   Skip confirmation prompt

# Example
hassio settings reset --force
```

#### `settings list`
List all available configuration options.

```bash
hassio settings list
```

## LLM/Agent Optimized Commands

### Entity Management

#### `entities`
List and filter entities with advanced options.

```bash
hassio entities [options]

Options:
  -d, --domain <domain>      Filter by domain
  -s, --state <state>        Filter by state
  -p, --pattern <pattern>    Filter by entity_id pattern
  -a, --attributes <attrs>   Include specific attributes (comma-separated)
  -l, --limit <n>            Limit returned rows
  --count                    Return count only
  --domains                  Group and count by domain

# Examples
hassio entities -d light -s on      # Lights that are on
hassio entities --count             # Count only
hassio entities --domains           # Group by domain
hassio entities --domains --limit 5 # Top 5 domains
hassio entities -d sensor -a unit_of_measurement,device_class
```

#### `query`
Query entities using simple expressions.

```bash
hassio query <expression> [--summary] [--limit <n>]

Query Syntax:
  domain:<name>                     Filter by domain
  state:<value>                     Filter by state
  name:<pattern>                    Filter by entity_id substring
  attributes:<name>                 Has attribute
  attributes:<name>=<value>         Attribute equals value

# Examples
hassio query "domain:light"
hassio query "domain:light state:on"
hassio query "name:living_room"
hassio query "domain:sensor attributes:unit_of_measurement=°C"
hassio query "domain:binary_sensor" --summary
hassio query "domain:light state:on" --limit 20
```

#### `discover`
Discover and categorize entities.

```bash
hassio discover [options]

Options:
  --domains      List domains with counts
  --unavailable  List unavailable entities
  -l, --limit <n>  Limit returned rows

# Examples
hassio discover                    # Full overview
hassio discover --domains          # Domain breakdown
hassio discover --unavailable      # Find problems
```

#### `inspect`
Deep inspect an entity.

```bash
hassio inspect <entity-id> [options]

Options:
  --history      Include recent history
  -l, --limit <n>  History entries limit (default: 10)

# Examples
hassio inspect light.living_room
hassio inspect sensor.temperature --history
hassio inspect sensor.temperature --history -l 5
```

#### `summary`
Get a compact summary of entities by domain and state.

```bash
hassio summary [options]

Options:
  --top-states <n>  Limit state distribution to top N entries (default: 20)
  --full-states     Include complete state distribution without truncation

# Returns:
# - total_entities
# - domains
# - by_domain
# - by_state_top
# - by_state (only with --full-states)
# - by_state_other_count (only when truncated)
# - unavailable_count
```

#### `batch`
Execute service calls in batch.

```bash
hassio batch -d <domain> -s <service> -e <entities> [--data <json>]

Required:
  -d, --domain <domain>      Service domain
  -s, --service <service>    Service name
  -e, --entities <entities>  Comma-separated entity IDs

Optional:
  --data <json>              JSON data for service

# Examples
hassio batch -d light -s turn_off -e light.living_room,light.kitchen,light.bedroom
hassio batch -d light -s turn_on -e light.living_room,light.kitchen --data '{"brightness": 200}'
```

## Registry Commands

#### `registries`
Query Home Assistant registries via WebSocket (HA 2024+ requires WebSocket for registry access).

```bash
hassio registries [options]

Options:
  --entities      List entity registry
  --devices       List device registry
  --areas         List area registry
  --floors        List floor registry
  --labels        List label registry
  --categories    List category registry
  --display       Use the compact enabled-entity display registry
  --decode-display
                  Expand compact display keys into descriptive field names
  -d, --domain <domain>      Filter by domain (entities only)
  --device-id <id>           Filter by device ID (entities only)
  --area-id <id>             Filter by area ID (devices/entities)
  --limit <n>                Maximum compact display entities to return
  --count                    Only return count

# Examples
hassio registries --display --limit 25                 # Lowest-token enabled entities
hassio registries --decode-display -d light --limit 10 # Descriptive compact rows
hassio registries --display --count                    # Count enabled display rows
hassio registries --entities --count                    # Count entities
hassio registries --devices --area-id area_living_room  # Devices in area
hassio registries --areas                               # List areas
hassio registries --entities -d light                   # Light entities only
hassio registries                                       # All registries
```

`--display` uses the official
`config/entity_registry/list_for_display` WebSocket command. Home Assistant
omits disabled entities and abbreviates fields to reduce bandwidth. Add
`--decode-display` when descriptive keys are more important than minimum token
cost. Domain, device, area, count, and limit filters work without downloading
the full registry through the CLI.

> **Note**: Full registry modes use WebSocket API (`config/entity_registry/list`, etc.). Area discovery falls back to entity states if WebSocket registry access is unavailable.

Registry failures (including `--display`) produce an explicit `success: false`
record with a sanitized `error` cause, and the command exits with status 1 after
reporting all selected registries. Successful results retain their existing
shape. An empty successful registry is therefore distinct from an unavailable
registry; a failed `--count` does not report a misleading zero count.
State-based area fallback data is still returned, but is marked unsuccessful
because it is only partial registry data. If that fallback also fails,
`fallback_error` preserves its sanitized cause alongside the WebSocket error.
Diagnostics redact the configured Home Assistant token, URL credentials, and
authorization credentials.

#### Registry topology and entity-ID settings (Core 2026.8.1+)

Use typed subcommands to inspect device-registry migrations, find devices that
share identifiers or connections across config entries, preview automatic
entity IDs, and manage Home Assistant's global entity-ID naming policy:

```bash
hassio registries composite-splits [--limit <n>|--all] [--count]
hassio registries linked-devices <device-id> [--limit <n>|--all] [--count]
hassio registries automatic-entity-ids <entity-ids...>
hassio registries entity-id-settings get
hassio registries entity-id-settings update --parts <ordered-csv>
hassio registries entity-id-settings update --reset
```

`composite-splits` returns deterministic rows with
`composite_device_id`, `split_device_ids`, and `primary_device_id`.
`linked-devices` returns the source device plus sorted linked device rows.
Both default to 100 rows and expose `count`, `returned_count`, and `truncated`;
use `--count` before adding topology to an agent context.

`automatic-entity-ids` accepts space- or comma-separated `domain.object_id`
values, removes duplicates while preserving request order, and returns nullable
automatic IDs. A null value means the supplied entity is not in the registry.

Entity-ID naming parts are an ordered unique subset of `floor`, `area`,
`device`, and `entity`; `device` and `entity` are mandatory. `update` requires
an administrator and is blocked locally before network I/O when read-only mode
is enabled. `--reset` restores Home Assistant's default policy. The corresponding
API-matrix probes are `automatic_entity_ids`, `registry_composite_splits`, and
`entity_id_settings`.

The topology and settings contracts are defined by the tagged Core 2026.8.1
[device registry](https://github.com/home-assistant/core/blob/2026.8.1/homeassistant/components/config/device_registry.py)
and [entity registry](https://github.com/home-assistant/core/blob/2026.8.1/homeassistant/components/config/entity_registry.py)
implementations; automatic-ID preview is also available on some older releases.
Older servers may return `unknown_command` for version-gated entries; this is an
availability boundary, not a malformed empty result.

### Registry CRUD Operations

#### `area-create`
Create a new area in Home Assistant.

```bash
hassio area-create [options]

Options:
  --name <name>              Area name (required)
  --icon <icon>              Area icon (e.g., mdi:sofa)
  --floor-id <floorId>       Floor ID to associate
  --labels <labels>          Comma-separated list of label IDs

# Examples
hassio area-create --name "Living Room" --icon "mdi:sofa"
hassio area-create --name "Kitchen" --floor-id ground_floor
```

#### `area-update`
Update an existing area.

```bash
hassio area-update [options]

Options:
  --area-id <areaId>         Area ID to update (required)
  --name <name>              New area name
  --icon <icon>              New icon
  --floor-id <floorId>       New floor ID (use 'null' to clear)
  --labels <labels>          Comma-separated list of label IDs
  --aliases <aliases>        Comma-separated list of aliases

# Examples
hassio area-update --area-id living_room --name "Main Living Room"
hassio area-update --area-id kitchen --floor-id null
```

#### `area-delete`
Delete an area.

```bash
hassio area-delete [options]

Options:
  --area-id <areaId>         Area ID to delete (required)
  --yes                      Skip confirmation

# Examples
hassio area-delete --area-id old_room --yes
```

#### `floor-create`
Create a new floor in Home Assistant.

```bash
hassio floor-create [options]

Options:
  --name <name>              Floor name (required)
  --icon <icon>              Floor icon (e.g., mdi:home-floor-1)
  --level <level>            Floor level (number)

# Examples
hassio floor-create --name "Ground Floor" --level 0
hassio floor-create --name "First Floor" --level 1 --icon "mdi:home-floor-1"
```

#### `floor-update`
Update an existing floor.

```bash
hassio floor-update [options]

Options:
  --floor-id <floorId>       Floor ID to update (required)
  --name <name>              New floor name
  --icon <icon>              New icon
  --level <level>            New level (number, use 'null' to clear)
  --aliases <aliases>        Comma-separated list of aliases

# Examples
hassio floor-update --floor-id ground_floor --name "Main Floor"
hassio floor-update --floor-id first_floor --level null
```

#### `floor-delete`
Delete a floor.

```bash
hassio floor-delete [options]

Options:
  --floor-id <floorId>       Floor ID to delete (required)
  --yes                      Skip confirmation

# Examples
hassio floor-delete --floor-id old_floor --yes
```

#### `label-create`
Create a new label in Home Assistant.

```bash
hassio label-create [options]

Options:
  --name <name>              Label name (required)
  --icon <icon>              Label icon (e.g., mdi:tag)
  --color <color>            Label color
  --description <desc>       Label description

# Examples
hassio label-create --name "Important" --color "red"
hassio label-create --name "Electronics" --icon "mdi:chip"
```

#### `label-update`
Update an existing label.

```bash
hassio label-update [options]

Options:
  --label-id <labelId>       Label ID to update (required)
  --name <name>              New label name
  --icon <icon>              New icon
  --color <color>            New color (use 'null' to clear)
  --description <desc>       New description (use 'null' to clear)

# Examples
hassio label-update --label-id important --name "Priority"
hassio label-update --label-id electronics --color null
```

#### `label-delete`
Delete a label.

```bash
hassio label-delete [options]

Options:
  --label-id <labelId>       Label ID to delete (required)
  --yes                      Skip confirmation

# Examples
hassio label-delete --label-id old_label --yes
```

## Config Entry Commands

#### `config-entries`
List/manage Home Assistant config entries.

```bash
hassio config-entries [options]

Options:
  -d, --domain <domain>     Filter by integration domain
  -s, --state <state>       Filter by entry state (e.g., loaded, setup_error)
  --source <source>         Filter by source (e.g., import, user)
  --count                   Return summary counts only
  --delete <entry-id>       Delete config entry by entry_id
  --yes                     Confirm destructive actions like --delete

# Examples
hassio config-entries --count
hassio config-entries --domain mqtt
hassio config-entries --state setup_error
hassio config-entries --delete <entry-id> --yes
```

## Statistics Commands

#### `statistics`
Query Home Assistant statistics data.

```bash
hassio statistics [options]

Options:
  -e, --entity-id <entities>  Entity ID(s), comma-separated (required)
  -s, --start-time <timestamp>  Start time (ISO format)
  -t, --end-time <timestamp>    End time (ISO format)
  -p, --period <period>         Period (5minute, hour, day, week, month)
  --types <types>               Statistics types (comma-separated)
  --during-period               Query during a specific period
  --metadata                    Query statistics metadata
  --count                       Return count-only summary

# Examples
hassio statistics -e sensor.temperature -p hour
hassio statistics -e sensor.temperature,sensor.humidity -s "2024-01-01T00:00:00Z" -t "2024-01-02T00:00:00Z"
hassio statistics -e sensor.energy -p day --types mean,max,min
hassio statistics --metadata --count
```

## List Management

### Todo Lists

#### `todo`
Manage todo lists.

```bash
hassio todo [options]

Options:
  --lists                    List all todo lists
  -e, --entity-id <entity>  Get items from a specific list
  -a, --add <summary>     Add a new todo item (requires --entity-id)
  --update <uid>           Update a todo item (requires --entity-id)
  --remove <uid>           Remove a todo item (requires --entity-id)
  -n, --name <summary>   New summary for update
  --description <desc>    Description for add/update
  --due <date>           Due date (ISO format) for add/update
  --complete             Mark item as completed
  --incomplete           Mark item as needing action
  --count               Only return count

# Examples
hassio todo --lists                    # List all todo lists
hassio todo -e todo.shopping           # Get shopping list items
hassio todo -e todo.shopping -a "Milk"  # Add item to list
hassio todo -e todo.shopping --update <uid> --complete  # Mark complete
hassio todo -e todo.shopping --remove <uid>  # Remove item
hassio todo --lists --count            # Count todo lists
```

### Shopping List

#### `shopping-list`
Manage shopping list.
Alias: `shopping`

```bash
hassio shopping-list [options]
hassio shopping [options]

Options:
  --list               List all items
  --pending            Show only pending items
  --completed          Show only completed items
  -a, --add <name>     Add a new item
  -u, --update <id>    Update an item
  -n, --name <name>    New name for update
  --complete           Mark as complete
  --incomplete         Mark as incomplete
  -d, --delete <id>    Delete an item
  --clear-completed    Clear all completed items
  --count              Only return count

# Examples
hassio shopping-list --list                      # List all items
hassio shopping-list --pending                   # Show pending
hassio shopping-list -a "Milk"                   # Add item
hassio shopping-list -u item_id --complete       # Mark complete
hassio shopping-list -d item_id                  # Delete item
hassio shopping-list --clear-completed           # Clear completed
```

### Notifications

#### `notifications`
Manage persistent notifications.

```bash
hassio notifications [options]

Options:
  --list                    List all notifications
  -c, --create <message>    Create a notification
  -t, --title <title>       Title for notification
  --id <notification-id>    Notification ID
  -d, --dismiss <id>        Dismiss a notification
  --dismiss-all             Dismiss all notifications
  --count                   Only return count

# Examples
hassio notifications --list                   # List notifications
hassio notifications -c "Alert!" -t "Warning" # Create notification
hassio notifications -d notification_1        # Dismiss notification
hassio notifications --dismiss-all            # Dismiss all
```

#### `notify`
Send notifications to a notify entity or through one of the older notify services.

```bash
hassio notify <target> -m <message> [options]
hassio notify --list

Arguments:
  <target>                   Notify entity (e.g., 'notify.phone') or service (e.g., 'mobile_app_phone', 'email')

Required for sending:
  -m, --message <message>    Notification message

Options:
  -t, --title <title>        Notification title
  --target <target>          Notification target (comma-separated); services only
  -d, --data <json>          Additional data as JSON string; services only
  --button <label>           Add a button (repeatable); services of the Companion app only
  --reply [label]            Add a button that opens a text field (label: Reply); services of the Companion app only
  --wait <duration>          Wait for the answer to --button or --reply, e.g. 90s, 20m or 1h
  --list                     List the notify entities and services

# Examples
hassio notify --list
hassio notify notify.phone -m "Front door opened"
hassio notify email -m "Alert!" -t "Warning" --target "user@example.com"
hassio notify mobile_app_phone -m "Test" -d '{"sound":"default"}'
```

##### Ask a question

With `--button` and `--reply` a notification of the Companion app becomes a question. `--wait` waits for the answer.

```bash
hassio notify mobile_app_phone --title "Release" -m "Merge now?" --button Yes --button No --reply --wait 20m -f json
```

| Outcome | Output | Exit code |
|---------|--------|-----------|
| Button pressed | `{"sent":true,"service":"notify.mobile_app_phone","answered":true,"answer":"Yes","reply_text":null}` | 0 |
| Text typed | `{"sent":true,"service":"notify.mobile_app_phone","answered":true,"answer":"Reply","reply_text":"Tomorrow"}` | 0 |
| No answer in time | `{"sent":true,"service":"notify.mobile_app_phone","answered":false,"answer":null,"reply_text":null}` | 6 |
| Connection lost while waiting | Error on stderr, no output: an answer may have been missed | 1 |
| Ctrl+C or SIGTERM | Message on stderr, no output | 130 or 143 |

- `answer` is the label of the button that was pressed, also for a text reply. The typed text is in `reply_text`.
- The question is sent once Home Assistant has confirmed the event subscription, so a quick answer is not lost.
- Every question has its own random id. Answers to other questions are ignored.
- After the result is printed, the question is cleared from the phone. If that fails, a warning goes to stderr and the
  result and exit code stay. A lost connection, Ctrl+C and SIGTERM clear it as well.
- Android shows at most three buttons, and `--reply` is one of them. More are refused, because the CLI cannot see
  which phone it writes to.
- Without `--wait` the question is only sent. The output then has the `tag` and the `actions`, so that an automation
  or `hassio ws subscribe -e mobile_app_notification_action` can match the answer.
- `--wait` needs the token of an administrator, because Home Assistant lets only administrators listen to this event.
- Notify entities take no buttons. Use the notify service of the phone, such as `mobile_app_phone`.
- `--data` can add other Companion app options, but not `actions` or `tag`. With `--wait`, `sticky` is set to keep the
  question on an Android phone when it is tapped beside the buttons; `--data` can change it.
- `--read-only` refuses a question like every other notification.

## System Commands

#### `restart`
Restart Home Assistant.

```bash
hassio restart
```

This sends the `homeassistant.restart` service call to restart Home Assistant.

#### `stop`
Stop Home Assistant.

```bash
hassio stop
```

This sends the `homeassistant.stop` service call to stop Home Assistant.

#### `persons`
List all persons (from entity states).

```bash
hassio persons [--count]
```

Returns: entity_id, state, friendly_name, device_trackers, user_id

#### `zones`
List all zones (from entity states).

```bash
hassio zones [--count]
```

Returns: entity_id, state, friendly_name, latitude, longitude, radius, passive

#### `analytics`
Get Home Assistant analytics data.

```bash
hassio analytics
```

Returns: active_integrations, addons, energy, homeassistant, installation_type, integration_count, state_count, uuid, version

#### `backups`
Manage Home Assistant backups (via service calls).

```bash
hassio backups [options]

Options:
  -c, --create <name>  Create a new backup
  -r, --restore <id>   Restore a backup
  --compressed         Create compressed backup (default: true)
  --password <password>  Password for backup

# Examples
hassio backups -c "Daily Backup"                         # Create backup
hassio backups -c "Secure Backup" --password "secret"    # Create encrypted backup
hassio backups -r backup_slug --password "secret"        # Restore backup
```

Note: Backup management requires Hass.io/Supervisor. For full backup management, use the Home Assistant UI.

## Conversation & Voice Assistant Commands

#### `conversation`
Interact with Home Assistant conversation/voice assistants.

```bash
hassio conversation [options]

Options:
  --agents                    List available conversation agents
  -t, --text <text>           Process text through conversation
  -a, --agent-id <agentId>    Agent ID to use
  -c, --conversation-id <id>  Conversation ID for context

# Examples
hassio conversation --agents                    # List agents
hassio conversation -t "turn on living room light"
hassio conversation -t "what time is it" -a homeassistant
```

#### `ask`
Ask Home Assistant a question (shortcut for conversation).

```bash
hassio ask <text> [options]

Options:
  -a, --agent-id <agentId>    Agent ID to use

# Examples
hassio ask "what time is it"
hassio ask "turn on all lights" -a homeassistant
```

## Search Commands

#### `search`
Search Home Assistant entities using the API.

```bash
hassio search <query> [options]

Options:
  -d, --domain <domain>  Filter by domain
  -a, --area <area>      Filter by area
  -s, --state <state>    Filter by state
  --quick                Use quick local search (no API)
  --count                Only return count
  -l, --limit <n>        Limit returned rows

# Examples
hassio search "living room"
hassio search "light" -d light --quick
hassio search "sensor" --count
```

If `/api/search` is unavailable on your Home Assistant instance, this command automatically falls back to local entity-state search.

#### `find`
Quick search for entities by name/ID pattern.

```bash
hassio find <pattern> [options]

Options:
  -d, --domain <domain>  Filter by domain
  -s, --state <state>    Filter by state
  --count                Only return count

# Examples
hassio find "living"
hassio find "temp" -d sensor
hassio find "battery" --count
```

## Text-to-Speech Commands

#### `tts`
Text-to-Speech operations.

```bash
hassio tts [options]

Options:
  --engines              List available TTS engines
  --list-engines         Alias for --engines
  -m, --message <text>   Message to speak
  -e, --engine <id>      TTS engine ID
  -p, --player <entity>  Media player entity ID
  -l, --language <lang>  Language code
  --clear-cache          Clear TTS cache

# Examples
hassio tts --engines
hassio tts -m "Hello world" -p media_player.living_room
hassio tts -m "Test" -e tts.cloud -l en
hassio tts --clear-cache
```

`--engines` reads the engines through the WebSocket command `tts/engine/list`
and returns `{ tts_engines }`. Each row has `engine_id` and
`supported_languages`; only legacy providers also have a `name`. An empty list
means that Home Assistant has no engines. A failed request prints an error and
exits with code 1.

#### `say`
Speak text through a media player (shortcut for TTS).

```bash
hassio say <message> -p <player> [options]

Required:
  -p, --player <entity>  Media player entity ID

Options:
  -e, --engine <id>      TTS engine ID

# Examples
hassio say "The front door is open" -p media_player.kitchen
hassio say "Welcome home" -p media_player.living_room -e tts.cloud
```

## Assist Pipeline Commands

#### `pipeline`
Manage Home Assistant Assist voice pipelines via WebSocket.

```bash
hassio pipeline <subcommand> [options]

Subcommands:
  list [--count]                      List all pipelines (or count)
  get <id>                            Get specific pipeline details
  create --name <name> [options]      Create a new pipeline
  delete <id>                         Delete a pipeline
  set-preferred <id>                  Set the preferred pipeline

Create options:
  --name <name>                Pipeline name (required)
  --language <lang>            Language code (default: en)
  --conversation-engine <id>   Conversation engine ID
  --stt-engine <id>            Speech-to-text engine ID
  --tts-engine <id>            Text-to-speech engine ID

# Examples
hassio pipeline list                              # List all pipelines
hassio pipeline list --count                      # Count pipelines
hassio pipeline get pipeline-001                  # Get pipeline details
hassio pipeline create --name "My Pipeline" --language en
hassio pipeline delete pipeline-001               # Delete a pipeline
hassio pipeline set-preferred pipeline-001        # Set preferred
```

## Automation Commands

#### `automations`
Manage Home Assistant automations.

```bash
hassio automations [options]

Options:
  --list               List all automations
  --on <entity>        Turn on automation
  --off <entity>       Turn off automation
  --toggle <entity>    Toggle automation
  --trigger <entity>   Trigger automation
  --reload             Reload all automations
  --count              Only return count

# Examples
hassio automations --list                    # List all automations
hassio automations --count                   # Count automations
hassio automations --trigger automation.morning_lights
hassio automations --toggle automation.evening_mode
hassio automations --reload                  # Reload all automations
```

#### `scripts`
Manage Home Assistant scripts.

```bash
hassio scripts [options]

Options:
  --list               List all scripts
  --run <entity>       Execute a script
  -d, --data <json>    JSON variables for script
  --reload             Reload all scripts
  --count              Only return count

# Examples
hassio scripts --list                        # List all scripts
hassio scripts --run script.good_morning    # Execute script
hassio scripts --run script.set_mode -d '{"mode":"party"}'
hassio scripts --reload                      # Reload all scripts
```

#### `scenes`
Manage Home Assistant scenes.

```bash
hassio scenes [options]

Options:
  --list               List all scenes
  --apply <entity>     Apply a scene
  --reload             Reload all scenes
  --count              Only return count

# Examples
hassio scenes --list                         # List all scenes
hassio scenes --apply scene.movie_night    # Apply scene
hassio scenes --reload                       # Reload all scenes
```

## LLM/Agent Helper Commands

#### `capabilities`
Probe and cache instance-specific API capability metadata for agent planning.

```bash
hassio capabilities [options]

Options:
  --refresh            Ignore cache and run live probes
  --ttl <seconds>      Cache TTL in seconds (default: 900)
  --count              Return summary counts only
  --api-matrix         Run a live API endpoint matrix probe with CLI mapping
  --agent-plan         Return an agent/LLM command plan derived from capabilities
  --agent-profile      Return a stable execution profile for agents/LLMs
  --agent-context      Return one merged payload (summary + plan + profile)
  --redact-private     Mask private report fields for safe sharing

# Examples
hassio capabilities
hassio capabilities --refresh
hassio capabilities --count
hassio capabilities --api-matrix
hassio capabilities --agent-plan
hassio capabilities --agent-profile
hassio capabilities --agent-context
hassio capabilities --agent-context --redact-private --format json
```

Returns a capability matrix for REST, WebSocket, config-entries, supervisor access, and service-derived conversation/TTS support.
`--agent-plan` returns `recommended_commands`, `avoid_commands`, and `notes` for safer agent orchestration.
`--agent-profile` returns `preferred_output_format`, per-capability statuses, `planning.fast_path`, and `planning.streaming_ready`.
`--agent-context` returns `summary`, `plan`, `profile`, and `suggested_sequence` in one response.

#### `schema`
Export CLI schema for LLM/agent consumption.

```bash
hassio schema [options]

Options:
  --commands           Export command schema
  --services           Export service schema from HA
  --entities           Export entity schema summary
  --output-contracts   Export machine-readable formatter contracts
  --full               Export full schema (all of the above)
  --count              Return counts only

# Examples
hassio schema --commands                     # Get command schema
hassio schema --services                     # Get service schema
hassio schema --output-contracts             # Get formatter contracts for parsers/CI
hassio schema --full                         # Get full schema
hassio schema --services --count             # Domain/section counts
```

#### `action`
Intelligent action helper for LLMs.

```bash
hassio action <intent> [options]

Arguments:
  <intent>             Natural language intent (e.g., 'turn on living room lights')

Options:
  --dry-run            Show what would be done without executing

# Examples
hassio action "turn on living room lights" --dry-run
hassio action "toggle kitchen switch"
hassio action "activate movie scene"
```

## Repairs Commands

Use Home Assistant's Repairs integration through typed WebSocket discovery and
administrator HTTP fix-flow contracts:

```bash
# Read-only issue discovery
hassio repairs list --count
hassio repairs list --severity critical --domain homeassistant --limit 20
hassio repairs show <domain> <issue-id> --format json-compact

# Confirmed state changes
hassio repairs ignore <domain> <issue-id> --yes
hassio repairs ignore <domain> <issue-id> --restore --yes
hassio repairs fix start <handler> <issue-id> --yes
hassio repairs fix status <flow-id>
hassio repairs fix submit <flow-id> --data '{"confirm":true}' --yes
```

`list` returns `{ count, by_severity, issues }`; `--count` omits issue rows and
`--limit` bounds detail. `show` returns `{ domain, issue_id, issue_data }`.
Fix commands return Home Assistant's typed data-entry flow state, including
`flow_id`, `step_id`, `data_schema`, `errors`, or a terminal result.

Ignore, restore, fix start, and fix submit require `--yes`. They are blocked by
`--read-only` or `HASSIO_READONLY=true`; list, show, and fix status remain
available. Issue and flow identifiers, placeholders, URLs, and issue data can
reveal private configuration and should not be persisted.

## Related Resource Topology

`related` exposes Core's `search/related` resource graph with deterministic
sorting and a separate limit for every returned resource type:

```bash
hassio related entity light.kitchen
hassio related device <device-id> --result-type automation --limit 20
hassio related area kitchen --count --format json-compact
```

Supported input and result types are `area`, `automation`,
`automation_blueprint`, `config_entry`, `device`, `entity`, `floor`, `group`,
`integration`, `label`, `person`, `scene`, `script`, and `script_blueprint`.
The stable envelope is `{ query, count, by_type, related }`; `--count` omits
identifiers. An upstream `unknown_error` is reported honestly because some
integration roots can fail inside Home Assistant even when the command itself
is registered. Returned identifiers are private instance topology.

## WebSocket Commands

#### `websocket` / `ws`
Access Home Assistant WebSocket API with full passthrough support.

```bash
hassio websocket --connect-test
hassio websocket status
hassio ws panels
hassio ws ping
hassio ws sign-path --path /api/states --expires 20
hassio ws exposure list --assistant conversation --limit 20
hassio ws call -T get_states
hassio ws call -T config/device_registry/list -d '{"area_id":"kitchen"}'
hassio ws target extract --entity-id light.kitchen
hassio ws target triggers --area-id kitchen
hassio ws target conditions --area-id kitchen
hassio ws target services --area-id kitchen
hassio ws target services --entity-id group.downstairs --no-expand-group
hassio ws target related --label-id lighting
hassio ws validate-config --action '[{"action":"light.turn_on","target":{"entity_id":"light.kitchen"}}]'
hassio ws validate-config --file automation.json
hassio ws automation-runtime test-condition --file automation.json
hassio ws automation-runtime observe-condition --file automation.json --wait-ms 10000
hassio ws automation-runtime execute-sequence --file automation.json
hassio ws traces list --domain automation --limit 20
hassio ws traces contexts --count
hassio ws subscribe --event-type state_changed --wait-ms 10000 --max-events 20
hassio ws subscribe-trigger --trigger '{"trigger":"event","event_type":"doorbell"}' --wait-ms 30000
hassio ws observe-entities --domain light --wait-ms 10000 --max-events 20
hassio ws automation-platforms --kind all
hassio ws bootstrap-integrations --wait-ms 10000 --max-events 5
hassio ws integrations list --limit 20
hassio ws entity-sources --count
hassio ws slugify "Kitchen Ceiling Light"
```

After authentication, the client negotiates Home Assistant's
`supported_features.coalesce_messages` protocol feature. It accepts both ordinary
single-message frames and coalesced JSON arrays, reducing transport overhead
without changing command output contracts.

#### `websocket observe-entities`

Collect Home Assistant's compact `subscribe_entities` initial snapshot and
bounded state deltas without polling the full REST state collection:

```bash
hassio ws observe-entities [options]

Options:
  --entity-id <ids>          Comma-separated entity IDs
  --domain <domains>         Comma-separated included domains
  --exclude-entity-id <ids>  Comma-separated entity IDs to exclude
  --exclude-domain <domains> Comma-separated domains to exclude
  --wait-ms <ms>             Positive collection duration (default: 5000)
  --max-events <n>           Positive change-event bound (default: 10)
  --no-initial               Omit initial snapshot rows from output
```

The normalized envelope is
`{subscription, initial_count, change_count, initial?, changes}`. Initial rows
expand Home Assistant's compressed state keys into `entity_id`, `state`,
`attributes`, `context`, `last_changed`, and `last_updated`. Change rows retain
lossless `added`, `changed`, and `removed` semantics; changed rows expose the
protocol's `set` and `remove` patches. Filtering is sent to Home Assistant so
unwanted entities are not transported, and the client always attempts
`unsubscribe_events` cleanup. This read-only command is safe under
`--read-only`.

```bash
hassio ws observe-entities --entity-id light.kitchen,sensor.temperature --max-events 5
hassio ws observe-entities --domain sensor --exclude-entity-id sensor.private --no-initial --format json-compact
```

#### `websocket automation-platforms`

Discover the current purpose-specific trigger and condition schemas that loaded
integrations publish through `trigger_platforms/subscribe` and
`condition_platforms/subscribe`:

```bash
hassio ws automation-platforms --kind trigger|condition|all \
  --wait-ms 100 --max-events 1
```

The stable envelope is
`{subscription: "automation_platforms", triggers?, conditions?}`. Catalog
events are merged by platform name, so a longer bounded wait can include
integrations loaded after the initial catalog. Use this before authoring an
automation, `ws target triggers|conditions` to narrow schemas to a target, and
`ws validate-config` to validate the final definition.

#### `websocket bootstrap-integrations`

Observe Core's stable `subscribe_bootstrap_integrations` readiness stream for a
bounded window:

```bash
hassio ws bootstrap-integrations \
  --wait-ms 10000 --max-events 5 --limit 100
hassio ws bootstrap-integrations --count --format json-compact
```

Each Core event maps integration domains to elapsed setup seconds. The CLI
normalizes valid values into deterministic
`{snapshot, domain, elapsed_seconds}` rows and returns
`{subscription, event_count, count, returned_count?, truncated?, pending_integrations?}`.
Use `--count` when integration names are not needed, `--all` to remove the row
bound, and positive `--wait-ms`, `--max-events`, and `--limit` values. The stream
emits only while bootstrap work remains, so zero events on an already-started
server is expected. The command is read-only and always attempts
`unsubscribe_events` cleanup.

#### `websocket integrations`, `entity-sources`, and `slugify`

Inspect stable Home Assistant Core integration metadata and entity provenance
without memorizing raw WebSocket command names:

```bash
hassio ws integrations list [--domain <domains>] [--limit <n>|--all] [--count]
hassio ws integrations get <domain>
hassio ws integrations setup [--domain <domains>] [--limit <n>|--all] [--count]
hassio ws integrations descriptions [--domain <domains>] [--limit <n>|--all] [--count]
hassio ws integrations wait <domain>
hassio ws entity-sources [--domain <domains>] [--entity-id <ids>] [--limit <n>|--all] [--count]
hassio ws slugify <text>
```

`integrations list` maps `manifest/list` into domain-sorted manifest rows;
`get` uses `manifest/get`; `setup` returns sorted `integration/setup_info`
timings; `descriptions` flattens the admin-only
`integration/descriptions` core/custom integration/helper catalogs into
`{domain, source, category, translated_name, ...metadata}` rows; and `wait` reports whether a domain finished
loading. `entity-sources` maps `entity/source` to deterministic
`{entity_id, domain}` rows. `slugify` delegates to Core's canonical `slugify`
handler so generated identifiers follow the server's rules. The typed slug
handler requires Home Assistant Core 2026.8 or newer; older servers return a
capability-classified `unknown_command` error and remain usable through every
other command.

List commands default to 100 returned rows and always report `count`,
`returned_count`, and `truncated`. Use `--count` before requesting detail,
`--limit` for bounded agent context, or explicit `--all` for a complete export.
Integration domains are validated locally as lowercase letters, numbers, and
underscores. These operations are read-only and safe with `--read-only`, though
descriptions requires an administrator. Entity IDs and raw integration metadata
may reveal private instance topology; do not persist live output in logs or
source control.

#### `websocket target`
Target-resolution helpers built on HA WebSocket commands:
- `extract` → `extract_from_target`
- `triggers` → `get_triggers_for_target`
- `conditions` → `get_conditions_for_target`
- `services` → `get_services_for_target`
- `related` → extract current `referenced_*` IDs, then return only matching entity/device/area/floor/label registry entries

```bash
hassio ws target extract --entity-id light.kitchen
hassio ws target extract --area-id kitchen --expand-group
hassio ws target extract --device-id <id> --include-secondary
hassio ws target triggers --entity-id light.kitchen
hassio ws target conditions --area-id kitchen
hassio ws target services --area-id kitchen,living_room --label-id lighting
hassio ws target related --entity-id light.kitchen
```

Common selector flags (all `target` subcommands):
- `--entity-id <ids>` comma-separated entity IDs
- `--device-id <ids>` comma-separated device IDs
- `--area-id <ids>` comma-separated area IDs
- `--floor-id <ids>` comma-separated floor IDs
- `--label-id <ids>` comma-separated label IDs

Each target helper requires at least one selector. `extract` preserves Home Assistant's
`referenced_entities`, `referenced_devices`, `referenced_areas`, and `missing_*`
response fields. `extract` and `related` default to Home Assistant's primary entities;
pass `--include-secondary` when configuration, diagnostic, or other non-primary
entities are required for complete topology. The generic `ws call` command remains the forward-compatible path
for every integration-specific WebSocket command. See the official
[WebSocket API contract](https://developers.home-assistant.io/docs/api/websocket/).

#### `websocket validate-config`

Validate automation definitions without executing them:

```bash
hassio ws validate-config [options]

Options:
  --trigger <json>    Trigger object or array
  --condition <json>  Condition object or array
  --action <json>     Action object or array
  --file <path>       JSON automation file; CLI values override matching fields
```

The file form accepts normal Home Assistant automation fields (`trigger`,
`condition`, and `action`) as well as the WebSocket wire names (`triggers`,
`conditions`, and `actions`). Other automation metadata such as `alias`, `mode`,
and `description` is ignored. At least one definition is required, and every
inline value must decode to a JSON object or array. CLI definitions take
precedence over the matching file fields.

The command sends the plural wire keys required by current Home Assistant Core,
then returns the server validation results in the selected global output format.
It is read-only and safe to use when global `--read-only` is enabled.

```bash
hassio ws validate-config \
  --trigger '{"trigger":"state","entity_id":"binary_sensor.door"}' \
  --condition '{"condition":"state","entity_id":"sun.sun","state":"above_horizon"}'
hassio ws validate-config \
  --action '[{"action":"light.turn_on","target":{"entity_id":"light.kitchen"}}]' \
  --format json-compact
hassio ws validate-config --file automation.json --format yaml
```

#### `websocket subscribe-trigger`

Observe one or more Home Assistant automation triggers for a bounded period
without firing the trigger or executing an action:

```bash
hassio ws subscribe-trigger [options]

Options:
  --trigger <json>    Trigger object or array as inline JSON
  --file <path>       JSON trigger object or array; --trigger takes precedence
  --variables <json>  Optional variables object supplied to the trigger
  --wait-ms <ms>      Positive observation duration (default: 5000)
  --max-events <n>    Positive result bound (default: 10)
```

The command requires a Home Assistant administrator because the official
`subscribe_trigger` WebSocket command is admin-only. It validates JSON shapes
and numeric bounds before connecting, subscribes, returns at most
`--max-events` results, then calls `unsubscribe_events` even when no trigger
fires. The selected global formatter receives
`{ subscription: "trigger", event_count, events }`.

```bash
hassio ws subscribe-trigger \
  --trigger '{"trigger":"state","entity_id":"binary_sensor.door"}' \
  --variables '{"source":"agent-observation"}' \
  --wait-ms 30000 --max-events 5 --format json-compact
hassio ws subscribe-trigger --file trigger.json --format toon
```

#### `websocket automation-runtime`

Evaluate condition truth, observe changed evaluations, and execute ad hoc action
sequences through stable Home Assistant Core WebSocket contracts:

```bash
hassio ws automation-runtime test-condition [options]
hassio ws automation-runtime observe-condition [options]
hassio ws automation-runtime execute-sequence [options]

Shared input options:
  --file <path>       Direct definition or normal automation JSON file
  --variables <json>  Optional variables object (test and execute only)

Definition options:
  --condition <json>  Single condition object (test and observe)
  --sequence <json>   Action object or sequence array (execute)

Observation bounds:
  --wait-ms <ms>      Positive observation duration (default: 5000)
  --max-events <n>    Positive changed-result bound (default: 10)
```

Inline definitions take precedence over `--file`. File inputs may be direct
definitions or ordinary automation documents: condition commands select
`condition`/`conditions`, while execution selects `action`/`actions`/`sequence`.
`test-condition` returns `{evaluation: "condition", result}` and preserves the
Core boolean plus any `template_errors`. `observe-condition` uses the admin-only
`subscribe_condition` contract, emits only changed result/error payloads, bounds
time and rows, unsubscribes, and returns
`{subscription: "condition", event_count, events}`.

`execute-sequence` validates through Core, executes as the authenticated admin,
and returns `{execution: "sequence", result}` with the Core context and optional
action response. It can change Home Assistant state. Global `--read-only` blocks
it at the transport boundary before a WebSocket connection is created. Prefer
`validate-config`, then `test-condition`, then `observe-condition`; execute only
after approval. Returned context, template output, and errors may contain private
instance details and should not be persisted.

```bash
hassio ws automation-runtime test-condition \
  --condition '{"condition":"template","value_template":"{{ is_state(\"sun.sun\", \"above_horizon\") }}"}'
hassio ws automation-runtime observe-condition --file automation.json \
  --wait-ms 30000 --max-events 3 --format json-compact
hassio ws automation-runtime execute-sequence --file automation.json \
  --variables '{"source":"approved-agent-run"}'
```

#### `websocket traces`

Diagnose stored automation and script executions through Home Assistant Core's
administrator-only, read-only trace contracts:

```bash
hassio ws traces list --domain automation|script \
  [--item-id <id>] [--limit <n>|--all] [--count]
hassio ws traces get --domain automation|script \
  --item-id <id> --run-id <id>
hassio ws traces contexts \
  [--domain automation|script --item-id <id>] \
  [--limit <n>|--all] [--count]
```

`list` calls `trace/list`, sorts summaries newest-first with deterministic
identifier tie-breakers, defaults to 50 rows, and reports
`{domain, item_id, count, returned_count, truncated, traces}`. `contexts` calls
`trace/contexts`, converts the context map into context-ID-sorted rows, and uses
the equivalent bounded envelope with `contexts`. Home Assistant requires its
optional `domain` and `item_id` context filters together; the CLI enforces that
pair before connecting. In either discovery command, `--count` omits rows and
private identifiers.

`get` calls `trace/get` with one `domain`, `item_id`, and `run_id`, then preserves
the complete Core trace object at the output root. The detail includes config,
context, trigger, step paths, execution state, and timestamps. It can therefore
contain entity IDs, user/context IDs, template output, and other private
instance data; consume it locally and do not persist it in source control, CI
logs, or tracker evidence. All three commands are safe under global
`--read-only`. Runtime breakpoint and debug mutations are intentionally outside
this typed command group; use generic `ws call` only with an explicit safety
review if those advanced contracts are needed.

```bash
# Estimate available evidence without identifiers
hassio ws traces list --domain automation --count
hassio ws traces contexts --count

# Fetch a bounded summary, then retrieve only the selected exact trace
hassio ws traces list --domain automation --item-id evening_lights --limit 5
hassio ws traces get --domain automation \
  --item-id evening_lights --run-id <run-id> --format json-compact
```

#### Typed frontend semantic discovery

`ws frontend` exposes the current official read-only Home Assistant frontend
WebSocket contracts without requiring raw protocol payloads:

- `version` calls `frontend/get_version` and returns the installed frontend
  package version independently from the Core version.
- `themes` calls `frontend/get_themes` and defaults to bounded summaries with
  `name` and `variable_count`. Use `--name`, `--limit`, `--all`, or `--count`;
  request raw theme variables only with `--include-values`.
- `icons --category <category>` calls `frontend/get_icons`. Official categories
  are `conditions`, `entity`, `entity_component`, `services`, and `triggers`.
  Use `--integration <domains>` to narrow the server response.
- `translations --language <code> --category <category>` calls
  `frontend/get_translations`. It accepts `--integration <domains>`,
  `--config-flow`, `--key <prefix>`, and the shared list bounds.

Catalog commands in row-returning modes use deterministic key/value rows and the
stable envelope `{count, returned_count, truncated, ...}`. `--count` returns
`count` plus the command's filter fields while omitting resource rows,
`returned_count`, and `truncated`. Theme names, variables, and translations can
reveal private customizations; count first, request a small slice, and do not
persist live payloads in source control.

```bash
hassio ws frontend version
hassio ws frontend themes --limit 20
hassio ws frontend themes --name "My Theme" --include-values
hassio ws frontend icons --category services --integration light --limit 50
hassio ws frontend translations --language en --category services \
  --integration light --key component.light --limit 50
```

#### Typed session and exposure operations

- `ws panels` returns the registered frontend panels via `get_panels`.
- `ws ping` verifies protocol liveness and returns the server `pong` envelope.
- `ws sign-path --path <path> [--expires <seconds>]` creates a short-lived
  authenticated path via `auth/sign_path`. The path must start with `/`; Home
  Assistant defaults the lifetime to 30 seconds. Treat the output as a credential
  and never write it to logs, tracker items, or source control.
- `ws exposure list` normalizes `homeassistant/expose_entity/list` into
  `{entity_id, assistant, exposed}` rows. Use `--entity-id`, `--assistant`,
  `--limit`, or `--count` to constrain large installations.
- `ws exposure enable|disable --entity-id <ids> --assistant <ids>` changes
  explicit voice-assistant exposure. Supported assistant IDs are `conversation`,
  `cloud.alexa`, and `cloud.google_assistant`. Global `--read-only` blocks changes.

```bash
hassio ws panels --format json
hassio ws ping
hassio ws sign-path --path /api/camera_proxy/camera.front --expires 15
hassio ws exposure list --entity-id light.kitchen --format json-compact
hassio ws exposure enable --entity-id light.kitchen --assistant conversation
hassio ws exposure disable --entity-id light.kitchen --assistant conversation
```

Exposure changes take effect immediately. Use `exposure list` before mutation and
restore the prior value after temporary validation.

## Supervisor Commands

#### `supervisor api`
Raw supervisor proxy passthrough.

```bash
hassio supervisor api -m GET -p /addons
hassio supervisor api -m GET --endpoint /addons
hassio supervisor api -m POST -p /addons/core_ssh/start
```

If supervisor access is unavailable, error responses include actionable guidance:
- `401`: token or permission scope issue for supervisor access
- `404`: installation does not expose supervisor endpoints (common on Core/Container)

#### `supervisor addons`
Add-on operations.

```bash
hassio supervisor addons --list
hassio supervisor addons --info core_ssh
hassio supervisor addons --start core_ssh
hassio supervisor addons --stop core_ssh
hassio supervisor addons --restart core_ssh
```

#### `supervisor host`
Host-level operations.

```bash
hassio supervisor host --reboot
hassio supervisor host --shutdown
```

#### `supervisor logs`
Fetch supervisor logs.

```bash
hassio supervisor logs
```

## Extended Commands

#### `energy`
Get Home Assistant energy dashboard preferences.

```bash
hassio energy
```

Returns energy dashboard configuration including device consumption, grid consumption, and production settings.

#### `weather`
Get weather forecasts from weather entities.

```bash
hassio weather [entity-id] [options]

Options:
  --type <type>        Forecast type (daily, hourly, twice_daily), default: daily
  --list               List all weather entities
  --count              Only return count

# Examples
hassio weather --list                      # List all weather entities
hassio weather weather.home --type daily   # Get daily forecast
hassio weather weather.home --type hourly  # Get hourly forecast
```

#### `health`
Get Home Assistant system health information.

```bash
hassio health
```

Returns system health data including Python version, installation type, timezone, and other system information.

#### `info`
Get comprehensive system information summary.

```bash
hassio info
```

Returns a consolidated summary including:
- API status
- Version
- Location name
- Timezone
- Entity statistics (total, domains, unavailable count)
- Top domains by entity count

## New Domain Commands

Commands for these HA domains were added during the final pre-release hardening cycle.

### `counter`
Manage Home Assistant counter helper entities.

```bash
hassio counter [options]

Options:
  -e, --entity-id <entityId>  Target counter entity (for --set)
  --increment <entityId>      Increment a counter by its configured step
  --decrement <entityId>      Decrement a counter by its configured step
  --reset <entityId>          Reset a counter to its initial value
  --set <value>               Set counter to specific value (use with --entity-id)
  --count                     Only return count of counter entities
  -s, --state <state>         Filter by state value

# Examples
hassio counter                                      # List all counters
hassio counter --count                              # Count counters
hassio counter --increment counter.daily_steps      # Increment
hassio counter --decrement counter.daily_steps      # Decrement
hassio counter --reset counter.daily_steps          # Reset to initial
hassio counter --entity-id counter.steps --set 10  # Set to value 10
```

### `siren`
Control Home Assistant siren entities.

```bash
hassio siren [options]

Options:
  --on <entityId>             Turn on a siren
  --off <entityId>            Turn off a siren
  --toggle <entityId>         Toggle a siren
  -e, --entity-id <entityId>  Target entity (use with --tone/--volume/--duration)
  --tone <tone>               Set the siren tone
  --volume <0-1>              Set volume level (0.0-1.0)
  --duration <seconds>        Duration in seconds
  --count                     Only return count of siren entities
  -s, --state <state>         Filter by state

# Examples
hassio siren                                        # List all sirens
hassio siren --on siren.alarm                       # Turn on
hassio siren --on siren.alarm --tone fire           # Turn on with specific tone
hassio siren --on siren.alarm --volume 0.8          # Turn on with volume
hassio siren --off siren.alarm                      # Turn off
hassio siren --toggle siren.doorbell                # Toggle
```

### `ai-task`
Interact with Home Assistant AI Task entities (OpenAI, local models, etc.).

```bash
hassio ai-task [options]

Options:
  -e, --entity-id <entityId>        Target AI task entity (e.g. ai_task.openai_ai_task)
  --generate-data <instructions>    Generate structured data using AI
  --generate-image <instructions>   Generate an image using AI
  --task-name <name>                Task name identifier (default: cli_task)
  --structure <json>                JSON schema structure for generate-data output
  --count                           Only return count of AI task entities
  -s, --state <state>               Filter by state

# Examples
hassio ai-task                                          # List all AI task entities
hassio ai-task --count                                  # Count AI tasks
hassio ai-task -e ai_task.openai_ai_task \\
  --generate-data "List 3 automation ideas" \\
  --task-name "automation_ideas"                        # Generate structured data
hassio ai-task -e ai_task.openai_ai_task \\
  --generate-image "Smart home dashboard" \\
  --task-name "dashboard_image"                         # Generate image
hassio ai-task -e ai_task.openai_ai_task \\
  --generate-data "Get room info" \\
  --structure '{"room":{"type":"string"}}'              # With JSON schema
```

**Note:** AI task services require `?return_response` (handled automatically). Server errors
may indicate missing API keys or model configuration issues.

### `event`
Browse Home Assistant event entities (read-only). Not to be confused with `events`
which lists HA event bus event types.

```bash
hassio event [options]

Options:
  -e, --entity-id <entityId>  Get a specific event entity
  --class <deviceClass>       Filter by device class (e.g. button, motion, doorbell)
  --count                     Only return count of event entities
  -s, --state <state>         Filter by state (ISO timestamp of last event)

# Examples
hassio event                             # List all event entities
hassio event --count                     # Count event entities
hassio event --class button              # List button-class events
hassio event -e event.hue_button_1      # Get specific event entity
```

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Success |
| 1 | Error (configuration, API, etc.) |
| 6 | `notify --wait`: no answer in time |
| 130, 143 | `notify --wait`: ended by Ctrl+C or SIGTERM after the question was sent |

## Error Handling

The CLI provides structured error output with clear problem descriptions and suggested fixes.

**Connection Error Example:**
```
❌ Failed to connect to Home Assistant at http://192.168.1.100:8123.
   Please check the URL and ensure Home Assistant is running.
```

**API Error Example:**
```
❌ API request failed: 401 - Unauthorized
   Status: 401
```

**Configuration Error Example:**
```
❌ Configuration not complete: Home Assistant URL is required.
   Set HASSIO_URL environment variable, add 'url' to ~/.hassio-cli/settings.json,
   or use --url option.
```

## Security Notes

- **Never commit tokens** to version control
- Config files are excluded from git via `.gitignore`
- Token is masked in `settings get` output
- Token is stored in `~/.hassio-cli/auth.json` (not in `settings.json`)
- `settings get` includes the resolved config path to avoid ambiguity
- Use environment variables for CI/CD pipelines
- Config file is written with `600` permissions (owner read/write only)

## Performance Tips

- Use TOON format (default) for minimal token usage
- Use `--count` instead of counting lines
- Use `--summary` for statistics
- Use `--minimal-response` with history for faster queries
- Use `--no-attributes` when you don't need attributes
- Batch operations instead of individual calls
- Filter using query parameters when possible
