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

## Hosted edition

Add one link to your AI app and run the audit there. There is nothing to install on your computer, no account with us and nothing to pay.

Leak Findr checks the ad health of a D2C store from inside your AI app. It looks for the places where your ads, analytics, store and shipping tool stop passing sales data to each other, and reports what is broken and where.

The Privacy, What you need and Install sections above are for the local edition. This section is for the hosted one.

The link:

```
https://mcp.aftrclick.com/mcp
```

### How it works

1. Add the link to your AI app (see below). A Connect page opens. Tap Connect.
2. Give your store address. Leak Findr reads a few of the store's public pages.
3. It guides you one file at a time: Shopify orders, shipping report, Meta Ads, Google Ads, Google Analytics and Tag Manager. Add each file to the chat, or skip it. Search Console can be added too, if you mention it.
4. Pick the problems that apply to you, one or several.
5. The report comes back in your chat.

It does not connect to your Meta, Google or Shopify accounts. You hand it exports.

### Add it to your AI app

**Claude:** open the Connectors directory at claude.ai/customize/connectors, select Add, then Add custom connector, and paste the link. On Team and Enterprise plans an Owner adds it under Organization settings > Connectors, and members then Connect.

Any AI app that accepts a remote MCP link with OAuth can add it; check the app's own help.

### Example prompts

> Check the ad health of my store, mystore.com, with Leak Findr.

> My Meta ads show more sales than my Shopify orders. Use Leak Findr to find out why.

> Many of my cash on delivery orders come back. Use Leak Findr to see where the data breaks.

### Tools

Five tools, all marked read-only:

- `leak_findr_start`: Start a Leak Findr audit
- `leak_findr_steps`: Ask about one tool and get its steps
- `leak_findr_read_file`: Read one file
- `leak_findr_skip`: Leave one tool out
- `leak_findr_report`: Get the report

### Your data

Full page: https://aftrclick.com/leak-findr/privacy/

- **What passes through.** Your files, your store address and a few of its public pages. A file arrives whole and may hold your customers' names, phone numbers, emails and addresses.
- **Why.** Only to make your report.
- **Who gets it.** Our server and your AI app, which may keep what it reads.
- **How long.** We keep no files or pages. Of your audit we hold only a short summary, no customer details, gone after 60 minutes idle, or 3 hours at most.
- **Delete or ask.** Ask your AI app to delete what it kept. Our summary goes by itself. Anything else: hello@aftrclick.com.
- **Leak Findr only reads.** It changes nothing, never places an order, never asks for a password.

### Limits

- 120 calls a minute per address. Past that, the server answers "Too many requests; try again in a minute."
- The orders file covers the last 60 days. A file with more than 1,000 orders is refused, and Leak Findr offers to leave Orders out.
- The sign-in lasts 1 hour and has no refresh. After that, connect again.
- A server restart ends open audits and sign-ins. Connect and start again.

### Connection details

Remote MCP over Streamable HTTP. OAuth 2.1 with dynamic client registration and PKCE.

### Support

gulshan@aftrclick.com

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
