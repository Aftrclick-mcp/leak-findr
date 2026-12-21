# Security: Leak Findr by aftrclick

## What Leak Findr touches

- It only reads. It does not change anything in your store's settings, your ad accounts, your analytics or your shipping tool, and it never places an order. On the store walk it adds one product to a shopper's cart, like a visitor would, and empties that cart again.
- Your own AI app drives your own Chrome, logged in as you, to read the pages of your tools. Leak Findr gives the AI app instructions and receives what it read. It does not open its own browser to your accounts.
- On the store walk it stops before payment and types no personal details.
- It keeps counts, the last 4 digits of long IDs and your report, on your computer. It never keeps names, phone numbers, emails, addresses, passwords or payment details. When it reads an order file, only the columns it uses are kept; customer names, emails, phone numbers and addresses are not read into a row. A run of 10 or more digits in a name field (a phone number, for example) is cut to its last 4 digits.
- Files you export from a tool (for example a Shiprocket orders file) are read from your Chrome download folder or Downloads, or the Leak Findr drop folder, `~/.leak-findr/drop/`. Only a plain file is opened (a link is not followed), the name cannot carry a path, and a very large file is refused. Order numbers are scrambled in memory before they are matched.
- Nothing goes to aftrclick. Leak Findr itself opens only three things: a page on your own computer (127.0.0.1) that shows your report; your store's public home page, to take your logo for the report; and, for the phone-size walk, a private browser window on your computer that visits your store signed out, with no cookies, and closes when the walk ends. Your AI app sees what it reads and may keep it, depending on its settings.
- The package has no install scripts and fetches no instructions while it runs.

## What has not been checked

- Tested on one live store with Claude Code on a Mac. Not tested on Windows or Linux, or in other AI apps.
- The phone-size store walk was tested on a test page only.
- If a page looks different from what Leak Findr expects, that source shows as not read and no finding comes from it.

## Known limits

- A program already running as you on your computer can do what you can do, including reading your report page on 127.0.0.1 while it is open.
- Your AI app, not Leak Findr, decides what it keeps of what it reads. Check its settings and ask it to delete what you do not want kept.

## Reporting a problem

To report a security problem privately, use "Report a vulnerability" on this repository's Security tab: https://github.com/Aftrclick-mcp/leak-findr/security/advisories/new. Please do not open a public issue for a security problem.
