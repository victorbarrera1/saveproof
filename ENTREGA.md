# Entrega: SaveProof 0.1.1

**Estado:** MVP completo y probado con el driver jsdom. Listo para publicar cuando lo
autorices. Nada se ha subido a GitHub ni a npm.

**Qué hace:** comprueba si un formulario guardó de verdad. Escribe un valor sintético
único, pulsa guardar, y verifica que el valor sigue después de recargar y, con alcance
`account`, al iniciar sesión otra vez desde un navegador limpio. Reintenta hasta un plazo
para escrituras demoradas y devuelve `pass`, `fail` o `inconclusive` con la secuencia de
observaciones, tiempos y una prueba Playwright reutilizable.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm ci` | Instala dependencias exactas |
| `npm run build` | Compila TypeScript a `dist/` |
| `npm test` | Pruebas unitarias y de integración |
| `npm run test:mcp` | Compila y prueba el servidor MCP por stdio |
| `npm run demo` | Demo de 20 segundos (dos «Saved» falsos y la corrección) |
| `npm run typecheck` | Revisión de tipos del código y de las pruebas |
| `node dist/cli.js verify --config examples/profile.json --emit-test` | Uso pedido en el encargo |

Requisitos: Node.js 22.22 o superior. Chromium de Playwright (`npx playwright install chromium`)
solo para revisar apps propias con el driver `playwright`.

## Versiones usadas

Node 22.23.5, npm 10.9.9, TypeScript 5.9.3, Vitest 5.1.2, @modelcontextprotocol/sdk 1.32.2,
playwright 1.66.0, jsdom 31.3.0, zod 4.6.7. Linux.

## Resultados (ejecutados de verdad, 15 dic 2026)

| Prueba | Resultado | Evidencia |
| --- | --- | --- |
| `npm run typecheck` | sin errores | salida de consola |
| `npm audit` | 0 vulnerabilidades | `evidencia/npm-audit.txt` |
| `npm test` | 51 pasan, 9 omitidas, 0 fallan (10 archivos: 8 pasan, 2 omitidos) | `evidencia/npm-test.txt` |
| `npm run test:mcp` | 5 de 5 pasan | `evidencia/npm-test-mcp.txt` |
| `npm run demo` | 3 de 3 veredictos esperados, sale con 0 | `evidencia/npm-demo.txt` |
| `verify --config examples/profile.json` (driver `auto`, cae a jsdom por ser la demo) | `fail`, `not_persisted_after_reload`, salida 1 (esperado) | `evidencia/verify-profile.json` |

Las **9 pruebas omitidas** son las que necesitan Chromium real (contrato del driver
Playwright y los criterios de aceptación con Chromium). En este entorno no se pudo
descargar Chromium, así que **no se ejecutaron**: no cuentan como aprobadas. El flujo de CI
las ejecuta instalando Chromium, pero ese flujo tampoco se ha ejecutado todavía.

Criterios de aceptación del encargo (verificados con jsdom):

| Criterio | Resultado |
| --- | --- |
| Guardado correcto pasa | pass |
| HTTP 200 con confirmación falsa y valor viejo falla | fail `not_persisted_after_reload`, `misleadingConfirmation: true` |
| Solo localStorage pasa en device y falla en account | pass / fail `not_visible_in_fresh_session` |
| Escritura confirmada dentro del plazo pasa | pass (y falla si llega después del plazo) |
| La segunda sesión no puede autenticarse | inconclusive `fresh_session_login_failed` |

## Versión 0.1.1

La 0.1.0 se cerró y luego, al verificar el ZIP en una copia limpia, `npm audit` mostró
2 alertas críticas (tinypool) y 1 moderada (@vitest/mocker), todas en dependencias de
desarrollo. La 0.1.1 sube Vitest de 3.2.7 a 5.1.2 y deja 0 alertas. Ninguna de las dos
versiones salió de este entorno.

## Servidor MCP

Herramienta `verify_save` (argumentos `config` o `configPath`, `driver`, `scope`,
`deadlineMs`, `emitTest`). Probado con el cliente oficial del SDK de MCP: inicializa,
lista herramientas, llama `verify_save` sobre la demo (falla en el error y pasa en la
corrección) y devuelve error de herramienta con argumentos inválidos.

## Compatibilidad por cliente

| Cliente | Configuración | Estado |
| --- | --- | --- |
| Cliente del SDK de MCP 1.32.2 | prueba automática | Protocolo verificado |
| Claude Code | `examples/clients/claude-code/.mcp.json` | Pendiente, no verificado |
| OpenAI Codex | `examples/clients/codex/.codex/config.toml` | Pendiente, no verificado |
| Cursor | `examples/clients/cursor/.cursor/mcp.json` | Pendiente, no verificado |
| Google Antigravity | `examples/clients/antigravity/.agents/mcp_config.json` | Pendiente, no verificado |

Ninguno de los cuatro clientes se pudo abrir en este entorno. Los archivos siguen el
formato documentado por cada uno. Pasos para verificarlos en `docs/compatibility.md`.

## Limitaciones

- Sin Chromium aquí: el driver Playwright, la demo con Chromium y la prueba emitida solo
  se revisaron por tipos, no se ejecutaron.
- jsdom ejecuta los scripts de la página dentro del proceso: solo para la demo o apps de
  confianza. No tiene motor de diseño.
- Un campo de texto por ejecución (`input`/`textarea`). Sin select, casillas ni editores ricos.
- El inicio de sesión debe expresarse con pasos de rellenar y pulsar (sin CAPTCHA, SSO ni códigos).
- La configuración MCP apunta a una ruta local porque el paquete no está en npm.

## Próxima tarea pendiente

Ejecutar el flujo de CI con Chromium (o en un equipo con Chromium) para correr las 9
pruebas omitidas y la prueba emitida, y verificar a mano al menos Claude Code y Cursor.

## Descripción para GitHub

Prove a form really saved: checks the value after reload and a clean signed-in session. CLI + MCP server.

Temas propuestos: ver `docs/github-metadata.md`.

## Guion de demo de 20 segundos

Ver `docs/demo-script.md`: `npm run demo` muestra el «Saved» falso con HTTP 200, el valor
que solo vive en localStorage visto desde una sesión limpia, y la corrección que pasa.

## Primera tarea para contribuir

Soporte para campos `<select>`: leer la opción elegida, elegir otra existente, y añadir un
escenario de demo con pruebas (detalle en `CONTRIBUTING.md`).

## Licencia propuesta

MIT (`LICENSE`, razones en `docs/license-proposal.md`).
