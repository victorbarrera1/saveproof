# SaveProof

**¿El formulario guardó de verdad?** SaveProof escribe un valor único en un formulario,
pulsa guardar y luego comprueba que el valor sigue ahí después de recargar y, si pides
alcance de cuenta, después de iniciar sesión otra vez desde un navegador limpio. Un aviso
verde de «Guardado» no es prueba. SaveProof te da un veredicto con la evidencia.

[Read in English](README.md)

![demo de saveproof en la terminal](docs/demo.gif)

```text
$ saveproof verify --config examples/local-only-account.json --driver jsdom
FAIL  Saved only in localStorage, account scope
  The app said "Saved", but a clean browser signed in to the same account still sees the old value. The change only lives on this device.

  scope: account   deadline: 3000 ms   driver: jsdom
  wrote: "saveproof-mxoffv3b-9774e4"   previous: "Ada Example"
  confirmation "Saved": shown after 3 ms
  writes: none (no request left the page)

  PASS         reload         New value seen 15 ms after saving.
                              seen: new@15ms
  FAIL         fresh-session  After the deadline it still shows the previous value (12 attempts).
                              seen: old@105ms old@369ms old@635ms ... old@3011ms
  total: 3248 ms
```

Es la salida real (abreviada en la última línea de intentos) contra la app de demostración
sintética que trae SaveProof; el código de salida es 1. La salida del programa está en inglés.

## Qué detecta

| Error | Lo que ve la persona | Veredicto |
| --- | --- | --- |
| El servidor responde HTTP 200 con `{"ok": false}` y la página confía en `res.ok` | «Guardado», valor antiguo al recargar | **fail** `not_persisted_after_reload` |
| El valor solo se guarda en `localStorage` | «Guardado», sobrevive a la recarga, no aparece en otro equipo | alcance device **pass**, alcance account **fail** `not_visible_in_fresh_session` |
| La escritura se encola y se aplica después | «Guardado», valor antiguo un momento | **pass** si llega dentro del plazo, si no **fail** |
| Se rechaza el segundo inicio de sesión | no se puede saber | **inconclusive** `fresh_session_login_failed` |
| El lector del servidor no coincide con la página | la página se ve bien, la API no | **fail** `server_reader_mismatch` |

Cómo funciona:

1. Abre un contexto de navegador limpio, inicia sesión con tus pasos y abre la página.
2. Lee el valor actual y escribe uno sintético nuevo, siempre distinto del anterior.
3. Pulsa guardar y espera tu texto de confirmación (si lo configuraste).
4. **Recarga:** recarga hasta ver el valor nuevo o hasta que se cumpla el plazo.
5. **Sesión limpia** (alcance account): un segundo contexto, sin copiar cookies ni
   almacenamiento, inicia sesión en la misma cuenta de prueba y vuelve a mirar, con
   reintentos acotados.
6. **Lector del servidor** (opcional): un GET a un endpoint JSON y compara un campo con JSON Pointer.
7. Imprime el veredicto, la secuencia de observaciones con tiempos y puede escribir una
   prueba `@playwright/test` reutilizable que repite la verificación (`--emit-test`).

## Instalación

Requisitos: Node.js 22.22 o superior y npm. Para navegadores reales, Chromium para Playwright.

SaveProof todavía no está publicado en npm. Desde una copia del repositorio:

```bash
npm ci
npm run build
npx playwright install chromium      # una vez, para revisar tus propias apps
node dist/cli.js --help
```

Comprobaciones rápidas que no descargan navegador:

```bash
npm test             # pruebas unitarias y de integración
npm run demo         # demo de 20 segundos: dos «Guardado» falsos y la corrección
npm run test:mcp     # cliente MCP <-> servidor por stdio
```

## Uso en tu app

Crea una configuración (esquema completo en
[`schema/saveproof.config.schema.json`](schema/saveproof.config.schema.json), referencia en
[docs/configuration.md](docs/configuration.md)) y ejecútala:

```bash
APP_TEST_EMAIL=test@example.test APP_TEST_PASSWORD=... \
  node dist/cli.js verify --config saveproof.json --emit-test
```

Usa una **cuenta de prueba**: SaveProof cambia el campo de verdad. Las credenciales se leen
de variables de entorno (`${env:NOMBRE}`) y nunca se escriben en el informe ni en la prueba generada.

Opciones: `--format json`, `--driver auto|playwright|jsdom`, `--scope device|account`,
`--deadline <ms>`, `--out informe.json`, `--emit-test`, `--emit-test-file <ruta>`.

Códigos de salida: `0` pasa, `1` falla, `2` no concluyente, `3` error de uso o de
configuración, `4` entorno (por ejemplo, falta Chromium), `5` error interno.

## Servidor MCP

El mismo motor funciona como servidor MCP local por stdio con una herramienta,
`verify_save` (argumentos: `config` o `configPath`, `driver`, `scope`, `deadlineMs`,
`emitTest`). Los registros van a stderr; stdout queda solo para MCP.

Las configuraciones para cada cliente están en [examples/clients/](examples/clients/):

| Cliente | Dónde copiarla |
| --- | --- |
| Claude Code | `.mcp.json` en tu proyecto, o `claude mcp add saveproof -- node /RUTA/ABSOLUTA/saveproof/dist/mcp/server.js` |
| OpenAI Codex | `.codex/config.toml` (proyecto de confianza) o `~/.codex/config.toml` |
| Cursor | `.cursor/mcp.json` o `~/.cursor/mcp.json` |
| Google Antigravity | `.agents/mcp_config.json` en el espacio de trabajo o `~/.gemini/config/mcp_config.json` |

Estado de compatibilidad: el protocolo se prueba con el cliente oficial del SDK de MCP
(`npm run test:mcp`). **Ninguno de los cuatro clientes se ha verificado a mano todavía**;
ver [docs/compatibility.md](docs/compatibility.md).

## Drivers

- `playwright`: Chromium real, un contexto nuevo por sesión. Es el predeterminado para tus URLs.
- `jsdom`: sin descargar navegador. Ejecuta los scripts de la página dentro del proceso,
  así que úsalo solo con la demo integrada o con una app de confianza. No tiene motor de
  diseño ni visibilidad CSS más allá de `display:none` en línea y `hidden`.

## Por qué no simplemente...

- **Una prueba de Playwright que espera el aviso**: es justo la prueba que pasa con estos
  errores. SaveProof mira el valor después de recargar y desde una segunda sesión limpia,
  con plazo para escrituras demoradas.
- **Playwright MCP u otros agentes de navegador**: dan clics genéricos y el agente tiene
  que acordarse de recargar, abrir un contexto limpio, volver a entrar y reintentar.
  SaveProof lo hace en una llamada con un veredicto estable y JSON.
- **Argus `verify_persistence`, vibe-testing**: las herramientas más cercanas; recargan una
  página o usan heurísticas de interfaz, sin segunda sesión limpia, plazo ni prueba generada.
  Comparación en [docs/alternatives.md](docs/alternatives.md).

## Limitación

SaveProof revisa un campo de texto por ejecución (valor de `input`/`textarea`). Todavía no
admite casillas, listas desplegables, editores de texto enriquecido ni archivos, y el inicio
de sesión debe poder expresarse con pasos de rellenar y pulsar (sin CAPTCHA, ventanas de SSO
ni códigos de un solo uso).

## Más

[Arquitectura](docs/architecture.md) · [Configuración](docs/configuration.md) ·
[Salida JSON](docs/json-output.md) · [Códigos de salida](docs/exit-codes.md) ·
[Guion de demo](docs/demo-script.md) · [Hoja de ruta](docs/roadmap.md) ·
[Contribuir](CONTRIBUTING.md) · Licencia: [MIT](LICENSE)
