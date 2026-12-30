# Documentation Index

- [Automated releases](RELEASING.md) — conditional daily release preparation, pm-generated changelog ownership, npm provenance, and Bun consumption verification.

Complete documentation for the Home Assistant CLI tool.

## Table of Contents

- [README](../README.md) - Installation and quick start
- [API Reference](./API.md) - Complete command reference
- [LLM Integration Guide](./LLM_INTEGRATION.md) - Agent/LLM optimized features
- [Agent Optimization Guide](./AGENT_OPTIMIZATION.md) - Agent-specific optimization features
- [Releasing Guide](./RELEASING.md) - Release process, CI/CD, npm publish workflow
- [Pull Request Review Loop](./PR_REVIEW_LOOP.md) - Exact-head checks, complete review inventory, reactions, and replies
- [Quality and Security Gates](./QUALITY_GATES.md) - Local/hosted parity, strict thresholds, and tool applicability
- [Project History](./PROJECT_HISTORY.md) - Pre-release development timeline and audit notes
- [Security Policy](../SECURITY.md) - Vulnerability reporting and secret handling rules

## Release Status

Current public release: **v2026.8.6** (2026-08-06).

- `CHANGELOG.md` tracks released and unreleased changes.
- Pre-release implementation progress and history audits are documented in `docs/PROJECT_HISTORY.md`.

## Quick Start

```bash
# Install (Bun)
bun install -g @unbrained/homeassistant-cli

# Install (npm)
npm install -g @unbrained/homeassistant-cli

# Setup (interactive wizard)
hassio settings wizard
hassio settings setup   # alias

# Or initialize from environment variables
hassio settings init

# Test connection
hassio status

# Validate configuration
hassio settings validate
```

## Configuration

Configuration is loaded in priority order (later overrides earlier):

1. Config files (`~/.hassio-cli/settings.json`, `~/.hassio-cli/auth.json`, `~/.hassio-cli/data.json`)
2. Environment variables (`HASSIO_URL`, `HASSIO_TOKEN`, etc.)
3. CLI options (`--url`, `--token`, `--format`)

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `HASSIO_URL` | Home Assistant URL | - |
| `HASSIO_TOKEN` | Long-lived access token | - |
| `HASSIO_FORMAT` | Output format | `toon` |
| `HASSIO_TIMEOUT` | Request timeout (ms) | `30000` |
| `HASSIO_READONLY` | Block write operations (`true`/`false`) | `false` |
| `HASSIO_CONFIG` | Config file path | `~/.hassio-cli/settings.json` |

### Configuration Commands

| Command | Description |
|---------|-------------|
| `settings wizard` | Interactive wizard or single-receipt non-interactive setup for agents/CI |
| `settings setup` | Alias for `settings wizard` |
| `settings init` | Initialize from environment variables |
| `settings validate` | Validate configuration and test connection |
| `settings doctor` | Agent-friendly diagnostics (API, output formats, supervisor probe) |
| `settings set` | Set configuration options |
| `settings get` | View current configuration (token masked, runtime summary by default) |
| `settings path` | Show settings/auth/data file paths |

All commands support global flags (`--url`, `--token`, `--format`, `--timeout`, `--read-only`, `--config`) and show them via `hassio <command> --help`.

`settings` commands may prompt to star `https://github.com/unbraind/homeassistant-cli` when `gh` is installed, authenticated, and the repo is not starred yet.

## Output Formats

| Format | Description | Best For |
|--------|-------------|----------|
| **TOON** (default) | Token-efficient structured format | LLMs, agents, automation |
| JSON | Pretty-printed JSON | Human readability |
| JSON-compact | Minified JSON | Data transmission |
| YAML | YAML format | Configuration files |
| Table | ASCII table | Terminal display |
| Markdown | Markdown table format | Docs, PR comments, reports |

## Command Categories

### Core API Commands

| Command | Description |
|---------|-------------|
| `status` | Check API status |
| `config` | Get Home Assistant configuration |
| `components` | List loaded components |
| `events` | List available events |
| `services` | List/filter service schema (`--domain`, `--service`, `--count`, `--flat`, `--schema`) |

### State Management

| Command | Description |
|---------|-------------|
| `states [entity-id]` | Get entity states (all or specific) |
| `set-state <entity-id> <state>` | Set/update entity state |
| `delete-state <entity-id>` | Delete entity state |

### Service & Event Operations

| Command | Description |
|---------|-------------|
| `call-service <domain> <service>` | Plan or execute a typed service action over REST or WebSocket |
| `fire-event <event-type>` | Fire an event |
| `render-template <template>` | Render a template |
| `handle-intent <name>` | Handle an intent |
| `check-config` | Validate configuration |

### History, Logs & Statistics

| Command | Description |
|---------|-------------|
| `history -e <entities>` | Get entity history |
| `logbook` | Get logbook entries |
| `error-log` | Get error log |
| `statistics` | Query historical statistics |

### Calendar & Media

| Command | Description |
|---------|-------------|
| `calendars` | List calendars |
| `calendar-events <entity-id>` | Get calendar events |
| `camera <entity-id>` | Get camera image |
| `media browse|search|resolve` | Read-only, bounded media discovery and signed-URL-safe resolution |
| `media-player` | Control `media_player.*` entities (play/pause/stop, volume, source, shuffle, repeat, play-media, join) |

### Device Control Commands

| Command | Description |
|---------|-------------|
| `light` | Control `light.*` entities (on/off/toggle, brightness, color, effect, transition, flash) |
| `switch` | Control `switch.*` entities (on/off/toggle) |
| `climate` | Control `climate.*` entities (temp, mode, preset, humidity, fan, swing) |
| `cover` | Control `cover.*` entities (open/close/stop, position, tilt) |
| `lock` | Control `lock.*` entities (lock/unlock/open, --code) |
| `fan` | Control `fan.*` entities (on/off/toggle, percentage, preset, direction, oscillation) |
| `remote` | Control `remote.*` entities (on/off/toggle, send-command, learn, delete) |

### Sensor Browse Commands

| Command | Description |
|---------|-------------|
| `sensor` | Browse `sensor.*` entities (`--class`, `--unit`, `--above`, `--below`, `--count`) |
| `binary-sensor` | Browse `binary_sensor.*` entities (`--class`, `--state`, `--count`) |
| `device-tracker` | Browse `device_tracker.*` entities (`--state`, `--home`, `--away`, `--source`, `--count`) |

### Registry Commands

| Command | Description |
|---------|-------------|
| `registries --display` | Compact enabled-entity registry for low-token agent discovery |
| `registries --decode-display` | Compact enabled entities with descriptive field names |
| `registries --entities` | Entity registry |
| `registries --devices` | Device registry |
| `registries --areas` | Area registry |
| `registries --floors` | Floor registry |
| `registries --labels` | Label registry |
| `registries --categories` | Category registry |

### List Management

| Command | Description |
|---------|-------------|
| `todo` | Manage todo lists |
| `shopping-list` | Manage shopping list |
| `notifications` | Persistent notifications |

### System Commands

| Command | Description |
|---------|-------------|
| `persons` | List persons (from entity states) |
| `zones` | List zones (from entity states) |
| `analytics` | System analytics |
| `backups` | Backup management (via service calls) |
| `timers` | Manage HA timers (list, start, pause, cancel, finish, change, reload) |
| `input` | Manage input helpers (boolean, text, number, select, datetime, button) |
| `button` | Press `button.*` entities (`--press`, `--count`) |
| `number` | Control `number.*` entities (`--set`, `--count`) |
| `select` | Control `select.*` entities (`--set`, `--next`, `--prev`, `--first`, `--last`, `--count`) |
| `update` | Manage `update.*` entities (`--install`, `--skip`, `--clear-skipped`, `--pending`, `--count`) |
| `counter` | Manage `counter.*` helpers (increment/decrement/reset/set_value) |
| `siren` | Control `siren.*` entities (on/off/toggle, `--tone`, `--volume`, `--duration`) |
| `ai-task` | Interact with `ai_task.*` entities (generate-data/generate-image) |
| `event` | Browse `event.*` entities (read-only) |
| `vacuum` | Control `vacuum.*` entities (start/pause/stop/return-to-base/locate, `--fan-speed`) |
| `valve` | Control `valve.*` entities (open/close/stop/toggle, `--position`) |
| `water-heater` | Control `water_heater.*` entities (on/off, `--temperature`, `--operation-mode`) |
| `sun` | Get sun/solar position (sunrise, sunset, elevation, azimuth) |
| `logger` | Manage log levels for HA components |
| `recorder` | Manage the recorder (purge, enable/disable) |
| `mqtt` | Interact with MQTT integration (publish, reload) |
| `schedule` | Manage schedule helper entities |
| `utility-meter` | Manage utility meter helpers |
| `system-log` | Clear or write system log entries |
| `frontend` | Manage frontend themes |
| `restart` | Restart Home Assistant |
| `stop` | Stop Home Assistant |
| `notify` | Send notifications, or ask a question with `--button`/`--reply` and `--wait` for the answer |

### Config Entry Commands

| Command | Description |
|---------|-------------|
| `config-entries` | List/filter/count/delete integration config entries |

### Repairs & Resource Topology

| Command | Description |
|---------|-------------|
| `repairs list` | List, filter, count, and bound active repair issues |
| `repairs show` | Read integration-provided data for one repair issue |
| `repairs ignore` | Explicitly ignore or restore an issue with `--yes` and read-only enforcement |
| `repairs fix` | Start, inspect, and submit administrator repair fix flows |
| `related <item-type> <item-id>` | Find sorted, per-type bounded Home Assistant resource relationships |

### Registry Intelligence

| Command | Description |
|---------|-------------|
| `registries --display` | Read Home Assistant's compact enabled-entity registry with bounds and optional descriptive keys |
| `registries composite-splits` | Map legacy composite device IDs to their Core 2026.8.1 split replacements |
| `registries linked-devices <device-id>` | Find cross-config-entry devices sharing identifiers or connections |
| `registries automatic-entity-ids <ids...>` | Preview nullable automatic entity IDs without changing the registry |
| `registries entity-id-settings get` | Inspect the global automatic entity-ID naming policy |
| `registries entity-id-settings update` | Set or reset the admin-only naming policy with read-only enforcement |

### WebSocket & Supervisor

| Command | Description |
|---------|-------------|
| `websocket` / `ws` | Coalesced passthrough plus typed target, automation runtime/trace, integration-intelligence, frontend semantic, provenance, session, and exposure operations |
| `ws subscribe-trigger` | Observe automation triggers for a bounded period without firing them (admin only) |
| `ws observe-entities` | Collect compact state snapshots and bounded add/change/remove deltas |
| `ws automation-platforms` | Discover current purpose-specific trigger and condition schemas |
| `ws bootstrap-integrations` | Observe bounded Core startup integration timing snapshots with count-first output |
| `ws traces` | Count, bound, correlate, and retrieve stored automation or script execution traces |
| `ws integrations` | List/get manifests, setup timings, descriptions, and load readiness with bounded output |
| `ws frontend` | Discover frontend version, bounded theme summaries, icons, and localized resources |
| `ws entity-sources` | Map readable entities to their providing integration domains |
| `ws slugify` | Generate identifiers with Home Assistant Core's canonical slug rules |
| `ws validate-config` | Validate trigger, condition, and action definitions without executing them |
| `ws automation-runtime` | Test/observe condition truth and execute read-only-guarded action sequences |
| `supervisor api` | Raw Supervisor proxy passthrough |
| `supervisor addons` | Add-on list/info/start/stop/restart |
| `supervisor host` | Host reboot/shutdown |
| `supervisor logs` | Fetch supervisor logs |

### LLM/Agent Optimized Commands

| Command | Description |
|---------|-------------|
| `entities` | List/filter entities with advanced options |
| `discover` | Discover and categorize all entities |
| `summary` | One-shot domain/state topology snapshot (`--top-states`, `--full-states`) |
| `query <expression>` | Query using simple expressions |
| `batch` | Execute service calls in batch |
| `inspect <entity-id>` | Deep inspect entity with history |
| `search <query>` | Search entities via API |
| `find <pattern>` | Quick search by name/ID pattern |
| `related <item-type> <item-id>` | Topology-aware related-resource search with count and result-type filters |
| `ask <text>` | Ask voice assistant a question |

### Conversation & Voice Commands

| Command | Description |
|---------|-------------|
| `conversation` | Interact with voice assistants |
| `ask <text>` | Shortcut for conversation (ask question) |
| `tts` | Text-to-Speech operations |
| `say <message>` | Speak text through media player |
| `pipeline list` | List all assist pipelines |
| `pipeline get <id>` | Get specific pipeline details |
| `pipeline create --name <name>` | Create a new assist pipeline |
| `pipeline delete <id>` | Delete an assist pipeline |
| `pipeline set-preferred <id>` | Set the preferred pipeline |

### Automation Commands

| Command | Description |
|---------|-------------|
| `automations` | Manage automations (list, trigger, toggle, reload) |
| `scripts` | Manage scripts (list, run, reload) |
| `scenes` | Manage scenes (list, apply, reload) |

### LLM/Agent Helper Commands

| Command | Description |
|---------|-------------|
| `capabilities` | Probe/cache runtime capability matrix for agent planning |
| `schema` | Export CLI schema and output formatter contracts for LLM consumption |
| `action <intent>` | Intelligent action helper for LLMs |

### Extended Commands

| Command | Description |
|---------|-------------|
| `energy` | Get energy dashboard preferences |
| `weather [entity-id]` | Get weather forecasts |
| `health` | Get system health information |
| `info` | Get comprehensive system summary |

## LLM/Agent Features

The CLI is optimized for use by LLMs and AI agents:

- **TOON Format**: Default output uses the official `@toon-format/toon` library for spec-conformant output (~40% token reduction)
- **Query Language**: Simple expression syntax for filtering
- **Batch Operations**: Execute multiple operations efficiently
- **Structured Output**: Predictable, parseable formats
- **Entity Discovery**: Comprehensive entity exploration
- **Registry Intelligence**: Query entity/device/area metadata, migration topology, linked identities, and naming policy
- **Statistics**: Historical data and analytics
- **List Management**: Todo lists, shopping list, notifications
- **Search Fallback**: Automatically uses local entity-state search if `/api/search` is unavailable
- **Capability Matrix**: `hassio capabilities` exposes per-instance API availability and scope hints
- **API Matrix Probe**: `hassio capabilities --api-matrix` returns live endpoint checks with mapped CLI commands and recommendations
- **Service Input Validation**: `call-service --validate-input` checks payloads against live HA service definitions before execution
- **Automation Validation**: `ws validate-config` checks triggers, conditions, and actions without executing them
- **Automation Runtime**: `ws automation-runtime` tests and observes conditions, then executes approved sequences behind read-only enforcement
- **Automation Trace Diagnostics**: `ws traces` provides count-first summaries, context correlation, and exact execution detail retrieval
- **Bounded Trigger Observation**: `ws subscribe-trigger` captures automation-level events with coalesced WebSocket transport
- **Frontend Semantic Catalogs**: `ws frontend` provides bounded version, theme, icon, and translation discovery for UI-aware agents
- **Token-Efficient State Deltas**: `ws observe-entities` filters at the server and returns bounded normalized changes
- **Automation Platform Discovery**: `ws automation-platforms` returns current trigger and condition schemas
- **Startup Readiness**: `ws bootstrap-integrations` provides bounded count-first pending integration timing snapshots
- **Integration Intelligence**: `ws integrations`, `ws entity-sources`, and `ws slugify` provide bounded metadata, provenance, readiness, and identifier contracts
- **Agent Plan Output**: `hassio capabilities --agent-plan` returns command recommendations and avoid-lists based on live capability probes
- **Agent Profile Output**: `hassio capabilities --agent-profile` returns a stable execution profile (`preferred_output_format`, `capabilities`, `planning.fast_path`, `streaming_ready`)
- **Agent Context Output**: `hassio capabilities --agent-context` returns combined summary + plan + profile for one-shot agent bootstrap
- **Private Redaction**: `hassio capabilities --redact-private` masks sensitive instance fields before sharing outputs
- **Output Contracts**: `hassio schema --output-contracts` exposes parser/media-type/schema guidance per formatter

See [LLM Integration Guide](./LLM_INTEGRATION.md) for detailed examples.

## API Coverage

### Core REST API
✅ Status and configuration  
✅ Entity states (GET/POST/DELETE)  
✅ Services and events  
✅ History and logbook  
✅ Templates and intents  
✅ Calendars and cameras  
✅ Bounded media source/player browse, search, and resolve

### Extended API
✅ Entity Registry  
✅ Device Registry  
✅ Area Registry  
✅ Floor Registry  
✅ Label Registry  
✅ Category Registry  
✅ Config Entries  
✅ Statistics API  
✅ Todo Lists  
✅ Shopping List  
✅ Persistent Notifications  
✅ Persons  
✅ Zones  
✅ Analytics  
✅ Backups  
✅ Automations
✅ Scripts
✅ Scenes
✅ LLM Schema Export
✅ Intelligent Action Helper
✅ Assist Pipeline Management
✅ Media Player Control
✅ Remote Control (IR/RF)
✅ Button Entities
✅ Number Entities
✅ Select Entities
✅ Update Entities
✅ Sensor Browse (sensor + binary_sensor)
✅ Device Tracker Browse (device_tracker)
✅ Sun/Solar position
✅ Logger management
✅ Recorder management
✅ MQTT integration
✅ Schedule helpers
✅ Utility meter helpers
✅ Counter helpers
✅ Siren control
✅ AI Task entities
✅ Event entities
✅ Vacuum control
✅ Valve control
✅ Water heater control
✅ System log management
✅ Frontend/themes management

## Project Structure

```
homeassistant-cli/
├── src/
│   ├── api/              # Home Assistant API clients
│   │   ├── client.ts     # Core API client
│   │   ├── registries.ts # Registry API client
│   │   ├── statistics.ts # Statistics API client
│   │   ├── lists.ts      # Lists API client
│   │   └── system.ts     # System API client
│   ├── commands/         # CLI command implementations
│   │   ├── core.ts       # Core API commands
│   │   ├── services.ts   # Service/event commands
│   │   ├── history.ts    # History/log commands
│   │   ├── media.ts      # Calendar/camera commands
│   │   ├── cli-config.ts # Configuration commands
│   │   ├── llm.ts        # LLM-optimized commands
│   │   ├── registries.ts # Registry commands
│   │   ├── statistics.ts # Statistics commands
│   │   ├── lists.ts      # List commands
│   │   └── system.ts     # System commands
│   ├── config/           # Configuration management
│   ├── formatters/       # Output formatters
│   ├── types/            # TypeScript definitions
│   ├── cli.ts            # CLI entry point
│   └── index.ts          # Library exports
├── tests/                # Test files
├── docs/                 # Documentation
└── dist/                 # Compiled output
```

## Development

### Requirements

- [Bun](https://bun.sh) - Primary runtime
- Node.js 20+ - For distribution

### Commands

```bash
# Install dependencies
bun install

# Build
bun run build

# Run tests
bun run test

# Run tests with coverage
bun run test:coverage

# Type check
bun run typecheck

# Development mode
bun run dev -- <command>
```

### Test Coverage

Current test run (2026-07-23): **1,209 tests passing across 112 test files** — coverage:
**100% statements, branches, functions, and lines**.
Live E2E result (2026-07-23): **passed** (`bun run test:e2e:live`, using the
compiled CLI against Home Assistant 2026.4.4).

## Security

- Never commit tokens to version control
- Config file is excluded from git via `.gitignore`
- Use environment variables in CI/CD
- Token is masked in configuration display
- Config file should have 600 permissions (owner read/write only)

## Related Resources

- [Home Assistant Documentation](https://www.home-assistant.io/docs/)
- [Home Assistant REST API](https://developers.home-assistant.io/docs/api/rest/)
- [TOON Format Specification](https://github.com/toon-format/toon)
