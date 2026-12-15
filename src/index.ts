export { verifySave, decide, type VerifyOptions } from "./engine.js";
export {
  configJsonSchema,
  configSchema,
  DEMO_SCENARIOS,
  loadConfigFile,
  parseConfig,
  type DemoScenario,
  type SaveProofConfig,
  type SaveProofConfigInput,
} from "./config.js";
export { emitPlaywrightTest } from "./emit.js";
export { formatHuman } from "./report.js";
export type {
  Attempt,
  CheckReport,
  Observation,
  ReasonCode,
  SaveProofReport,
  Verdict,
} from "./report.js";
export { ConfigError, EnvironmentError, EXIT, type ExitCode } from "./errors.js";
export { startDemoApp, DEMO_USER, type DemoApp, type DemoAppOptions } from "./demo-app/server.js";
export { DRIVER_CHOICES, type DriverChoice } from "./drivers/index.js";
export { REPORT_SCHEMA_VERSION, VERSION } from "./version.js";
