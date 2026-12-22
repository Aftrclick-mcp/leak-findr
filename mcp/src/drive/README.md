# Leak Findr by aftrclick (v0.5, the AI drives your Chrome)

Windows: built, not yet tested. No listing claims Windows.

## Install

Add this to your AI tool's MCP settings. The version is pinned, so a later release, or someone who takes over the publisher account, cannot change what runs on your computer:

```json
{ "mcpServers": { "leak-findr": { "command": "npx", "args": ["-y", "leak-findr-mcp@0.5.1"] } } }
```

Do not use `@latest` or leave the version off.

Check the download matches the release. This prints the hash npm holds for this exact version. The same hash is shown on the package's page on npmjs.com for 0.5.1:

```
npm view leak-findr-mcp@0.5.1 dist.integrity
```

The package has no install scripts and fetches no instructions while it runs. The only thing it opens is a page on your own computer (127.0.0.1) for your report.
