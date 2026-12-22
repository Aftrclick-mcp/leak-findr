# Leak Findr by aftrclick

A free audit of your D2C store, run by your own AI app. It finds where your store and your ad, analytics and shipping tools stop talking to each other, and shows you the one problem that matters most.

## What it reads

Your AI app opens your own Chrome, where you are already logged in, and reads:

- Shopify
- Meta Ads and Meta Events Manager
- Google Ads
- Google Analytics
- Google Tag Manager
- Shiprocket (shipping)
- Google Search Console, from an export file you give it

It also walks your store like a shopper, at desktop and phone size, and stops before payment. It only reads. It changes nothing in your store settings or accounts, and it types no personal details. On the walk it adds one product to a shopper's cart and empties it again, like a visitor would.

## Not in this version

GoKwik, Shopflo, WATI and other WhatsApp tools, Unicommerce, and shipping partners other than Shiprocket.

## Privacy

Full page: https://aftrclick.com/leak-findr/privacy/

- **It runs completely on your computer.** Leak Findr is an MCP that runs inside your own AI app. We don't run it for you.
- **We don't hold your data.** Nothing goes to aftrclick.
- **Leak Findr keeps** counts, the last 4 digits of long IDs and your report, all on your computer. Ask your AI app to delete them at any time.
- **Leak Findr never keeps** names, phone numbers, emails, addresses, passwords or payment details.
- **Your AI app** sees what it reads and may keep it, depending on its settings.
- **Leak Findr only reads.** It changes nothing and never places an order.

Questions: hello@aftrclick.com

## What you need

- Node.js 22.5 or newer
- Google Chrome
- An AI app that can control Chrome, for example Claude Code or Claude Desktop with the Claude in Chrome extension
- You logged in to your tools in that Chrome

Tested on a Mac. Not tested on Windows or Linux.

## Install

Claude Code: add this to `.mcp.json` in your project, or in `~/.claude.json`.

```json
{
  "mcpServers": {
    "leak-findr": {
      "command": "npx",
      "args": ["-y", "leak-findr-mcp@0.5.2"]
    }
  }
}
```

This installs Leak Findr from npm (package `leak-findr-mcp`). To install straight from this repository instead, use `"args": ["-y", "github:Aftrclick-mcp/leak-findr"]`.

Claude Desktop: add the same block to `claude_desktop_config.json` (Settings, Developer, Edit Config), then restart Claude Desktop.

To run from a folder on your computer instead, download this repository, run `npm install` in that folder once, and use its path:

```json
{
  "mcpServers": {
    "leak-findr": {
      "command": "node",
      "args": ["/path/to/leak-findr/mcp/src/drive/server.js"]
    }
  }
}
```

Then say to your AI app:

> Audit my store with Leak Findr

## What you get

A report that opens on your computer:

- The one problem that matters most, first.
- The reasons behind it, each with where it was found and how it was checked.
- A "Get aftrclick to fix this" button that opens an email to hello@aftrclick.com.

The report says what is broken. It does not give fix steps.

## Tested

Tested on one live store with Claude Code on a Mac. The phone-size walk was tested on a test page only.

## Licence

Apache-2.0. See LICENSE and NOTICE.
