import { readFile } from "node:fs/promises";
import { z } from "zod";
import { ConfigError } from "./errors.js";

/** Built-in synthetic scenarios served by the local demo app. */
export const DEMO_SCENARIOS = [
  "correct",
  "http200-logic-error",
  "local-only",
  "delayed-write",
  "invalid-session",
] as const;
export type DemoScenario = (typeof DEMO_SCENARIOS)[number];

const selector = z
  .string()
  .min(1, "selector must not be empty")
  .describe("Playwright selector (CSS, text=, role=...). The jsdom driver accepts CSS only.");

const pathSchema = z
  .string()
  .regex(/^\/[^\s]*$/, "must be an absolute path that starts with '/'")
  .describe("Path on the target, starting with '/'.");

const demoTarget = z
  .object({
    demo: z.enum(DEMO_SCENARIOS).describe("Built-in synthetic scenario to start on a free local port."),
    writeDelayMs: z
      .number()
      .int()
      .min(0)
      .max(60_000)
      .optional()
      .describe("Only for 'delayed-write': how long the demo server waits before applying a save. Default 1200."),
  })
  .strict();

const urlTarget = z
  .object({
    baseUrl: z
      .string()
      .url()
      .refine((u) => /^https?:\/\//i.test(u), "baseUrl must use http or https")
      .describe("Base URL of the app under test, for example http://127.0.0.1:3000."),
  })
  .strict();

const loginStep = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("fill"),
      selector,
      value: z.string().describe("Text to type. Use ${env:NAME} to read it from an environment variable."),
    })
    .strict(),
  z.object({ action: z.literal("click"), selector }).strict(),
]);

const loginSchema = z
  .object({
    path: pathSchema.describe("Login page path."),
    steps: z.array(loginStep).min(1),
    success: z
      .object({
        selector: selector.optional(),
        text: z.string().min(1).optional(),
      })
      .strict()
      .refine((s) => s.selector !== undefined || s.text !== undefined, {
        message: "login.success needs a selector, a text or both",
      })
      .describe("What proves the sign-in worked: an element, a text on the page, or both."),
  })
  .strict();

const serverReaderSchema = z
  .object({
    path: pathSchema.describe("JSON endpoint read with the session's cookies."),
    pointer: z
      .string()
      .regex(/^(\/.*)?$/, "pointer must be a JSON Pointer such as /displayName")
      .describe("RFC 6901 JSON Pointer to the saved value in the response."),
  })
  .strict();

export const configSchema = z
  .object({
    $schema: z.string().optional(),
    version: z.literal(1).describe("Config format version."),
    name: z.string().min(1).max(200).optional().describe("Human name for this check."),
    target: z.union([demoTarget, urlTarget]),
    page: pathSchema.describe("Page that holds the form."),
    field: selector.describe("Input or textarea whose value is changed and checked."),
    saveButton: selector.describe("Control that saves the form."),
    expectedMessage: z
      .string()
      .min(1)
      .optional()
      .describe("Confirmation text the app shows after saving, for example 'Saved'."),
    messageSelector: selector.optional().describe("Where the confirmation appears. Defaults to the whole page."),
    scope: z
      .enum(["device", "account"])
      .default("device")
      .describe("device: the value must survive a reload. account: it must also appear in a clean browser after a new sign-in."),
    deadlineMs: z
      .number()
      .int()
      .min(0)
      .max(120_000)
      .default(5_000)
      .describe("How long a save may take to become visible, per check."),
    pollIntervalMs: z
      .number()
      .int()
      .min(50)
      .max(10_000)
      .default(250)
      .describe("Wait between reloads while the deadline has not passed."),
    valuePrefix: z
      .string()
      .max(40)
      .regex(/^[\w .:-]*$/, "valuePrefix may only contain letters, digits, spaces and . _ : -")
      .default("saveproof-")
      .describe("Prefix of the unique synthetic value typed into the field."),
    login: loginSchema.optional(),
    serverReader: serverReaderSchema.optional(),
    timeouts: z
      .object({
        navigationMs: z.number().int().min(1_000).max(120_000).default(15_000),
        actionMs: z.number().int().min(250).max(60_000).default(5_000),
      })
      .strict()
      .default({ navigationMs: 15_000, actionMs: 5_000 }),
  })
  .strict()
  .superRefine((cfg, ctx) => {
    if (cfg.scope === "account" && cfg.login === undefined && !("demo" in cfg.target)) {
      ctx.addIssue({
        code: "custom",
        path: ["login"],
        message: "scope 'account' needs a login section so a clean browser can sign in again",
      });
    }
    if (cfg.messageSelector !== undefined && cfg.expectedMessage === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["messageSelector"],
        message: "messageSelector only makes sense together with expectedMessage",
      });
    }
  });

export type SaveProofConfigInput = z.input<typeof configSchema>;
export type SaveProofConfig = z.output<typeof configSchema>;
export type LoginConfig = NonNullable<SaveProofConfig["login"]>;
export type LoginStep = LoginConfig["steps"][number];

/** Login used for the built-in demo app when the config gives none. */
export const DEMO_LOGIN: LoginConfig = {
  path: "/login",
  steps: [
    { action: "fill", selector: "#email", value: "ada@example.test" },
    { action: "fill", selector: "#password", value: "synthetic-password" },
    { action: "click", selector: "#sign-in" },
  ],
  success: { selector: "#login-status[data-state='ok']" },
};

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const where = issue.path.length > 0 ? issue.path.join(".") : "(root)";
      return `  - ${where}: ${issue.message}`;
    })
    .join("\n");
}

/** Validates an already-parsed object and applies defaults. */
export function parseConfig(input: unknown, source = "config"): SaveProofConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) {
    throw new ConfigError(`Invalid ${source}:\n${formatIssues(result.error)}`);
  }
  const cfg = result.data;
  if ("demo" in cfg.target && cfg.login === undefined) {
    cfg.login = structuredClone(DEMO_LOGIN);
  }
  return cfg;
}

/** Reads and validates a JSON config file. */
export async function loadConfigFile(path: string): Promise<SaveProofConfig> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    throw new ConfigError(`Cannot read config file ${path}: ${(err as Error).message}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    throw new ConfigError(`Config file ${path} is not valid JSON: ${(err as Error).message}`);
  }
  return parseConfig(json, `config file ${path}`);
}

const ENV_REF = /\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g;

/** Lists the environment variables a string refers to with ${env:NAME}. */
export function envRefs(value: string): string[] {
  return [...value.matchAll(ENV_REF)].map((m) => m[1] as string);
}

/** Replaces ${env:NAME} with the variable's value. Missing variables are a config error. */
export function resolveEnv(value: string, env: NodeJS.ProcessEnv = process.env): string {
  return value.replace(ENV_REF, (_match, name: string) => {
    const found = env[name];
    if (found === undefined) {
      throw new ConfigError(`Environment variable ${name} is referenced in the config but is not set`);
    }
    return found;
  });
}

/** JSON Schema of the config file, generated from the same validator the CLI uses. */
export function configJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(configSchema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  return {
    $id: "https://github.com/victorbarrera1/saveproof/blob/main/schema/saveproof.config.schema.json",
    title: "SaveProof config",
    ...schema,
  };
}
