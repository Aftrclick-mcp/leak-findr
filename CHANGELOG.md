# Changelog

## 0.5.2

Listing metadata for the MCP Registry and Glama. No change to what Leak Findr reads or reports.

## 0.5.1

The report's "What we saw" now reads in plain words.

- Every figure the report shows from your shipping file, Shopify, ad accounts, Analytics, Tag Manager and Search Console is a sentence a store owner would say, not a label such as "file cod parcels".
- A figure Leak Findr has no sentence for is left out; it never shows its raw name.
- The question "Is yourstore.com your store?" shows the store's own name only when it adds something.

Shiprocket file, counts change from 0.5.0:

- A store with several items in one order now counts one shipment per order (and per AWB), not one per line. Your shipment, cash-on-delivery and return counts can be lower than 0.5.0 gave. The new numbers are the right ones.
- Orders you ship yourself (SELF FULFILLED) are counted as shipments, not as returns and not as a courier's result.
- Dates written like "6 Dec 2026, 11:18 PM" are read, and the heading "Order Delivered Date" is recognised, so delivery days come out.
- The average delivery time counts only parcels that have both dates.
- Empty cells (N/A, -, nan) are read as empty, so an unshipped order no longer shows as an "Other" courier.
- If the file only has a per-line "Product Price" column, the cash-on-delivery amount is left unread rather than shown too low.

The steps now match the real pages for Shopify, Meta Ads, Meta Events Manager, Google Ads, Google Analytics, Tag Manager and Shiprocket, in the report's "Not read yet" lines too. Meta Events Manager and Google Ads conversions have no file to download: they are read on screen.

## 0.5.0

A new edition. Your own AI app drives your own Chrome and reads your store's tools. Nothing leaves your computer.

- Reads Shopify, Meta Ads, Meta Events Manager, Google Ads, Google Analytics, Google Tag Manager and Shiprocket, and walks your store up to the payment step.
- Builds a report on your computer: the one problem that matters most first, then the reasons, with where and how each was checked.
- Replaces the Chrome extension edition (0.4.x). The extension is not part of this release.
- Not in this version: GoKwik, Shopflo, WATI and other WhatsApp tools, Unicommerce, and shipping partners other than Shiprocket.
