# Leak Findr by aftrclick

Leak Findr by [aftrclick](https://aftrclick.com) reads your Shopify orders in your own Chrome, only after you click a button, and shows you in your Claude chat where your store's tools are not passing information to each other. Your Shiprocket shipping file, and your Meta Ads Manager export if you have one, are read from a folder on your Mac. With Shopify alone, the report shows a tick for Shopify and lists Meta, Google and other apps as pending for full analysis. Shopify alone is not enough to find broken places.

It reads. It does not change anything in your store, your ad accounts or your shipping tool.

## Read this first: what has been tested

- Tested on copies of Shopify pages that run on one computer. It has not been run on a real store.
- Automated tests pass on those copies. The tests are kept out of this repository.
- In our own attack tests, we could not make it read a file outside its folder in a real race. With the timing forced by hand, a program already running as you on your computer could make it read one. This is listed under Known limits.
- A run in real Chrome has not been done. Chrome's own permission prompt and the removal of the permission after a read have not been tried.
- Claude Desktop is the host this was built for. It has not been run in Claude Desktop.
- The held-out test cases and the 5-second timing check were not run.
- If a Shopify page looks different from the copies, that source shows "not read" and no finding comes from it.

## What you need

- A Mac. It has not been run on Windows or Linux.
- Chrome 116 or later (the lowest version the extension's manifest allows; not tested) and Claude Desktop.
- To be signed in to your Shopify admin in that Chrome.
- A shipping file exported from Shiprocket. A file from any other shipping tool is refused.
- Optional: a Meta Ads Manager export, if you run Meta ads.
- If an older Leak Findr extension is installed in your Chrome: it is a different, older product, and nothing on this page covers it. Remove it first (step 5).

## Set up

About fourteen short steps, in Chrome on a Mac with Claude Desktop.

1. In Chrome, sign in to your Shopify admin.
2. Download two files from https://github.com/Aftrclick-mcp/leak-findr/releases/latest: leak-findr-live-read-0.4.1.zip (for Chrome) and leak-findr-mcp-0.4.1.mcpb (for Claude). Not "Source code".
3. Double-click the zip file. It opens into a folder. This is your Leak Findr extension folder.
4. Move your Leak Findr extension folder to Documents and leave it there. Chrome uses it from that place, so do not move or delete it later.
5. In Chrome, type chrome://extensions in the address bar and press Enter. If "Leak Findr" or "Leak Findr Live Read" is listed, click Remove on it.
6. Turn on the switch at the top right called "Developer mode".
7. Click "Load unpacked" and choose your Leak Findr extension folder in Documents.
8. Click the puzzle piece next to the address bar and pin Leak Findr. This is the icon you click to open Leak Findr.
9. In Claude Desktop, open Settings, then Extensions, then Advanced settings, choose Install Extension, and pick leak-findr-mcp-0.4.1.mcpb.
10. If Claude Desktop asks you to restart, restart it.
11. In a new Claude chat, type: Check my store with Leak Findr. Claude shows a code like 51873-48291537.
12. Copy that code, click the Leak Findr icon in Chrome, and paste it into "Code from Claude". Keep the Leak Findr panel open until the read is done. Keep your Shopify admin as the open tab.
13. Click "Read my store". If Chrome asks, allow Leak Findr on your Shopify admin.
14. Shopify alone is not enough for Leak Findr to find broken places. If you ship with Shiprocket, download your shipping file from Shiprocket, then tell Claude "add my shipping file". Each time you ask without naming a file, Claude shows you the folder to put it in. When the file is there, tell Claude its name. If you run Meta ads, you can also put your Meta Ads Manager export in the same folder and tell Claude its name.

To check your downloads: the release also holds a file called `SHA256SUMS`. Put it in the same folder as the two files from step 2 and run `shasum -a 256 -c SHA256SUMS` there, before step 3. Chrome does not review a folder you load yourself.

## What Leak Findr reads

- **Your Shopify orders from the last 60 days**, in the Shopify admin tab that is open in your Chrome, after you click "Read my store". Chrome asks for permission for that site. The reader asks Shopify for the orders list and the order count only, with GET requests and a fixed list of fields that has no names or addresses. If a phone number or email address turns up in a field it reads, that source is "not read". Each read needs its own click.
- **Your Shiprocket shipping file** (.csv or .txt) in the Leak Findr drop folder, `~/.leak-findr/drop/`. You give Claude the file name only. Leak Findr refuses a file that is a link, is not a regular file, is over 10 MB, or sits in a folder that others can write to. It also refuses a name with a path in it, a file from another tool, and a file with a value that looks like an email address or phone number in a column it reads. Order numbers in the file are scrambled in the tool's memory before they are matched. A file you gave for one store is dropped if you then read a different store.
- **A Meta Ads Manager export** in the same drop folder, if you name it to Claude. Leak Findr never reads Meta Ads from the Meta page. Claude never asks about Meta and never pauses for it; if you have not named an export, the report tells you how to add one. If you give your Meta Ads export as the shipping file, Leak Findr sees it is a Meta file and reads it as Meta. It refuses a file it cannot find or open, a file that is not a Meta Ads Manager export it can read, and a file with phone numbers or email addresses in it.
- **The example store**, only if the person who starts the tool switches it on (`LEAK_FINDR_FIXTURE=example`). Every reply then starts with "This is the example store, not your store."

## Leak Findr cannot read these yet

- Your Meta Ads pages. Meta Ads numbers come only from an export you name.
- Your Google Ads numbers; your Google Analytics visits and purchases; what Meta and Google are told when an order comes back or is cancelled; your settings inside your shipping tool; your Google Tag Manager tags; your WhatsApp and email tools.
- Meta match quality. Any check that needs it shows "not read".
- Shipping files from any tool other than Shiprocket.
- A store with more orders in the last 60 days than Leak Findr can read in one go. The report says so.

## What the report is

A numbered list of the places where two of your tools are not talking to each other. Each place says what it does to your business, then a "Why" line with the two tools and the broken connection. You can ask to open a place to see how it was checked. The report gives no fix steps, no verdict on any rate and no figure added up across places.

When it finds something, it ends with one question: "Do you want aftrclick to fix these?" If you say yes, you get a list to copy and keep. You decide whether to send this list to anyone. You can copy this list and share it with whoever looks after your setup.

## Where your data goes

- Your shop data stays on your computer. Aftrclick never sees it, though your AI app may keep the report, depending on its settings.
- The pairing code, the report and the status text appear in your Claude chat.
- The report prints numbers, dates, fixed words, and your store's short Shopify name (letters, digits and hyphens).
- The extension's manifest names two hosts: `admin.shopify.com`, requested when you click and meant to be removed after the read, and `127.0.0.1`, your own computer.
- The read travels from the Shopify tab to the Leak Findr panel and from there to the Leak Findr tool on your computer, through a connection that listens only on 127.0.0.1. It needs the one-time code from your chat: 8 digits, valid for 2 minutes, one use, three wrong tries.
- Reads are held in the Leak Findr tool's memory. When it starts, Leak Findr makes a hidden folder, ~/.leak-findr/, with your Leak Findr drop folder inside it, and writes nothing else.
- For the safest run, use Leak Findr in a chat without web, email or file-writing tools.

## Known limits

- A program on your computer that can watch your screen or clipboard can see the code in your chat and try to pair first. It cannot pair without the code, three wrong tries lock the code, and if it does pair first you are told the code was already used.
- A program on your computer can stop Leak Findr from pairing, or end a session, for as long as it runs. You see "could not connect" and need a new code. Nothing is read and no data is exposed.
- The read passes over your computer's local connection signed, not encrypted. Someone with administrator rights who can capture that local traffic could work out the pairing code from a captured exchange and pair their own program, or send your request before you do and drop your session. They could already read your Chrome session.
- A program running as you can put a file into your Leak Findr drop folder, or move one in after Leak Findr has checked it, and Leak Findr will read it, because it then really is in the folder. That program could do the same by copying a file there.
- If you change your drop folder's access list in macOS so that other people may add files, Leak Findr does not notice: it checks only the usual permission settings. A file put there by another user is still refused, because Leak Findr reads only files you own.
- A program already running as you on your computer could make Leak Findr read a file from outside the drop folder, by swapping the file, the folder and a link four times, each at an exact moment around the read. In our testing this worked only with the timing forced by hand; it did not work in a real race. It gives such a program nothing it could not get by copying a file into the folder.
- The store name is chosen by whoever created the store, so a store named with words prints those words.

## A finding looks wrong

Tell us on the issues page: https://github.com/Aftrclick-mcp/leak-findr/issues.

## Security

To report a security problem privately, use "Report a vulnerability" on this repository's Security and quality tab, or see SECURITY.md.

## For developers

Node.js 22.5 or later. The tool is `src/server.js` and speaks MCP over standard input and output. The Chrome extension and the tool are in this repository: https://github.com/Aftrclick-mcp/leak-findr. The tests are kept out of this repository. Mac only.

## Licence

Apache-2.0. Source: https://github.com/Aftrclick-mcp/leak-findr. Published by [aftrclick](https://aftrclick.com).
