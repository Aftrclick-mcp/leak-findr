# Security: Leak Findr by aftrclick

## What Leak Findr touches

- It only reads. It does not change anything in your store, your ad accounts or your shipping tool.
- It reads your Shopify orders from the last 60 days, in the Shopify admin tab that is open in your Chrome, after you click "Read my store". Chrome asks for permission for that site. The reader asks Shopify for the orders list and the order count only, with GET requests and a fixed list of fields that has no names or addresses. If a phone number or email address turns up in a field it reads, that source is "not read". Each read needs its own click.
- It reads your Shiprocket shipping file (.csv or .txt) in the Leak Findr drop folder, `~/.leak-findr/drop/`. You give Claude the file name only. It refuses a file that is a link, is not a regular file, is over 10 MB, or sits in a folder that others can write to. It also refuses a name with a path in it, a file from another tool, and a file with a value that looks like an email address or phone number in a column it reads. Order numbers in the file are scrambled in the tool's memory before they are matched. A file you gave for one store is dropped if you then read a different store.
- It reads a Meta Ads Manager export in the same drop folder, if you name it to Claude. It never reads Meta Ads from the Meta page. If you give your Meta Ads export as the shipping file, Leak Findr sees it is a Meta file and reads it as Meta. It refuses a file it cannot find or open, a file that is not a Meta Ads Manager export it can read, and a file with phone numbers or email addresses in it.
- Your shop data stays on your computer. Aftrclick never sees it, though your AI app may keep the report, depending on its settings.
- The read travels from the Shopify tab to the Leak Findr panel and from there to the Leak Findr tool on your computer, through a connection that listens only on 127.0.0.1. It needs the one-time code from your chat: 8 digits, valid for 2 minutes, one use, three wrong tries.
- The pairing code, the report and the status text appear in your Claude chat. The report prints numbers, dates, fixed words, and your store's short Shopify name (letters, digits and hyphens).
- Reads are held in the Leak Findr tool's memory. When it starts, Leak Findr makes a hidden folder, ~/.leak-findr/, with your Leak Findr drop folder inside it, and writes nothing else.

## What has not been checked

- Tested on copies of Shopify pages that run on one computer. It has not been run on a real store.
- Automated tests pass on those copies. The tests are kept out of this repository.
- In our own attack tests, we could not make it read a file outside its folder in a real race. With the timing forced by hand, a program already running as you on your computer could make it read one. This is listed under Known limits.
- A run in real Chrome has not been done. Chrome's own permission prompt and the removal of the permission after a read have not been tried.
- Claude Desktop is the host this was built for. It has not been run in Claude Desktop.
- The held-out test cases and the 5-second timing check were not run.
- If a Shopify page looks different from the copies, that source shows "not read" and no finding comes from it.

## Known limits

- A program on your computer that can watch your screen or clipboard can see the code in your chat and try to pair first. It cannot pair without the code, three wrong tries lock the code, and if it does pair first you are told the code was already used.
- A program on your computer can stop Leak Findr from pairing, or end a session, for as long as it runs. You see "could not connect" and need a new code. Nothing is read and no data is exposed.
- The read passes over your computer's local connection signed, not encrypted. Someone with administrator rights who can capture that local traffic could work out the pairing code from a captured exchange and pair their own program, or send your request before you do and drop your session. They could already read your Chrome session.
- A program running as you can put a file into your Leak Findr drop folder, or move one in after Leak Findr has checked it, and Leak Findr will read it, because it then really is in the folder. That program could do the same by copying a file there.
- If you change your drop folder's access list in macOS so that other people may add files, Leak Findr does not notice: it checks only the usual permission settings. A file put there by another user is still refused, because Leak Findr reads only files you own.
- A program already running as you on your computer could make Leak Findr read a file from outside the drop folder, by swapping the file, the folder and a link four times, each at an exact moment around the read. In our testing this worked only with the timing forced by hand; it did not work in a real race. It gives such a program nothing it could not get by copying a file into the folder.
- The store name is chosen by whoever created the store, so a store named with words prints those words.

## Using it safely

- For the safest run, use Leak Findr in a chat without web, email or file-writing tools.

## Reporting a problem

To report a security problem privately, use "Report a vulnerability" on this repository's Security and quality tab: https://github.com/Aftrclick-mcp/leak-findr/security/advisories/new. Please do not open a public issue for a security problem.
