---
name: mcp-local
description: Usa los servidores MCP ya instalados (longhand para memoria de sesiones, chrome-devtools-mcp para navegar e inspeccionar webs) desde Aider mediante ./bin/mcp. Úsala cuando haga falta recordar trabajo previo, buscar en internet o inspeccionar una página, sin instalar nada.
license: Propietario (Klinario Replay)
metadata:
  proyecto: klinario-replay
  puente: bin/mcp
---

# MCP local sin instalar nada

Aider no habla MCP (0.86.2 no tiene cliente). El puente `./bin/mcp` abre el servidor MCP por stdio y devuelve la respuesta al chat, así que **sí se pueden usar los MCP ya instalados**:

```bash
/run ./bin/mcp list                 # solo servidores ya instalados
/run ./bin/mcp tools <servidor>     # herramientas que expone
/run ./bin/mcp call <servidor> <herramienta> '{"arg":"valor"}'
```

## Servidores disponibles

### `longhand` — memoria de sesiones (43 sesiones, ~29k eventos)

Herramientas útiles: `recall`, `search`, `list_sessions`, `get_session_timeline`, `get_file_history`, `replay_file`, `get_stats`, `recall_project_status`.

```bash
/run ./bin/mcp call longhand recall '{"query":"klinario replay licencias"}'
/run ./bin/mcp call longhand search '{"query":"depcruise fronteras"}'
/run ./bin/mcp call longhand get_file_history '{"path":"src/data/csv.ts"}'
```

Úsalo **antes** de rediseñar algo: si ya se decidió antes, la respuesta está ahí.

### `chrome-devtools-mcp` — navegador real (Chrome ya instalado)

Herramientas: `navigate_page`, `take_snapshot` (texto de la página), `list_pages`, `list_console_messages`, `list_network_requests`, `lighthouse_audit`, `take_screenshot`, `evaluate_script`.

```bash
/run ./bin/mcp call chrome-devtools-mcp navigate_page '{"url":"https://ejemplo.com"}'
/run ./bin/mcp call chrome-devtools-mcp take_snapshot
```

Esto sustituye a `/web` de Aider, que intentaría instalar Playwright dentro de su venv.

## Reglas

- **Nunca** uses `npx -y` ni `uvx` para arrancar un MCP: descargan paquetes. El puente los bloquea a propósito (error con código 3).
- Si de verdad hace falta uno que se descarga: `MCP_PERMITIR_DESCARGAS=1 ./bin/mcp ...`, y solo con permiso explícito del usuario.
- Salidas grandes: recorta con `| head -60` para no llenar el contexto.
- El timeout por defecto es 90 s; se cambia con `MCP_TIMEOUT=120`.
- Añadir un servidor nuevo = añadirlo a `.mcp.json` del repo (formato `mcpServers`, el mismo de Claude Code), sin tocar código.
