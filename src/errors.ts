/**
 * Exit codes shared by the CLI and documented in docs/exit-codes.md.
 * The MCP server reports the same verdicts inside its JSON result instead.
 */
export const EXIT = {
  PASS: 0,
  FAIL: 1,
  INCONCLUSIVE: 2,
  USAGE: 3,
  ENVIRONMENT: 4,
  INTERNAL: 5,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** The user gave a config or arguments that cannot work. */
export class ConfigError extends Error {
  override readonly name = "ConfigError";
  readonly exitCode: ExitCode = EXIT.USAGE;
}

/** Something outside the config is missing, for example the Chromium binary. */
export class EnvironmentError extends Error {
  override readonly name = "EnvironmentError";
  readonly exitCode: ExitCode = EXIT.ENVIRONMENT;
}
