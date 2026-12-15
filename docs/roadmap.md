# Roadmap

## 0.1.x (this release)
- Engine with reload, fresh signed-in session and server reader checks, bounded deadline.
- CLI (`verify`, `schema`, `demo-app`), versioned JSON, exit codes.
- MCP stdio server with `verify_save`.
- Playwright and jsdom drivers; synthetic demo app with five scenarios.
- Emitted `@playwright/test` regression file.

## Next
1. Run the Playwright driver tests and the emitted tests in CI with Chromium, and record results.
2. Verify the four MCP clients by hand and fill `docs/compatibility.md`.
3. Field types: `<select>`, checkbox, radio, `contenteditable`.
4. Several fields in one run, and forms that save on blur without a button.
5. Sign-in via a stored Playwright `storageState` file for apps with SSO, as an opt-in
   (keeping the clean-session check honest about what it copies).
6. Publish to npm so clients can run `npx saveproof-mcp`.
7. GitHub Action wrapper that comments the verdict on a pull request.
