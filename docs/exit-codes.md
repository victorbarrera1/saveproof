# Exit codes

| Code | Name | When |
| --- | --- | --- |
| 0 | PASS | Every required check saw the new value within the deadline |
| 1 | FAIL | A required check still saw another value after the deadline |
| 2 | INCONCLUSIVE | SaveProof could not test: sign-in failed, page or field missing, server reader unavailable |
| 3 | USAGE | Bad arguments, unreadable or invalid config, missing `${env:...}` variable |
| 4 | ENVIRONMENT | Something outside the config is missing, such as Chromium |
| 5 | INTERNAL | A bug in SaveProof; please report it with the stderr output |

The MCP tool does not exit: it returns the verdict inside the report. Codes 3 and 4
become tool errors (`isError: true`) with the same message.
