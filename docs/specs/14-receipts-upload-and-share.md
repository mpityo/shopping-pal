# 14 · Receipts by upload and the share sheet

**Type:** feature · **Size:** small · Matt (Dec 14): no email address with Pinload in it; receipts are uploaded or shared through the phone's own share sheet.

## What changes

- **Import a Receipt leads with Choose a PDF or Photo**, a full-width button. On iPhone the system picker offers the photo library, the camera and Files; on Android, Files and the camera.
- **Pasting is folded under Paste the Text Instead.** It opens by itself when a file has been read (so the text can be checked) or when text was shared in.
- **One line on the share sheet, fitted to the phone:**
  - Android: share a receipt from another app's share menu and pick Cartload, once Cartload is on the home screen. This already worked (the manifest's `share_target` and `/share-receipt` in `sw.js`); it's now said where people import.
  - iPhone: iOS doesn't list Cartload in the share sheet, so tap Share, then Save to Files (or Save Image), and choose it here.
- No email way in, and the copy no longer points at emailed receipts. Labels are title case: Import a Receipt, Read the Receipt.
- Tapping Read the Receipt with nothing chosen or pasted says so instead of a parsing error.

## What iOS doesn't allow

A Home Screen web app can't be a share target on iPhone: Safari doesn't support the Web Share Target API, so Cartload never appears in the share sheet's app row. The ways around it all need something outside Cartload (a native app or share extension, or a Shortcut the person builds). Save to Files, then Choose a PDF or Photo, is two taps and needs nothing installed, so that's what the app says.

## Code

`receipts.sharePlatform(userAgent)` and `receipts.shareHint(platform)` (DOM-free), `views/receipts.js` (`openImporter`), styles at the end of `app.css`. README's Importing receipts section matches.

## Tests (`test/receipt-share.test.mjs`)

The platform from real iPhone and Android user agents; the line for each, with no em dashes; the manifest still takes PDFs, photos and text by POST; the importer mentions no email.
