# MunchKit

[Open MunchKit](https://begonebot.github.io/MunchKit/) · [Download the HTML file](https://github.com/begoneBOT/MunchKit/raw/refs/heads/main/docs/index.html)

A personal toolbox that fits in one HTML file. Search with **/**, press **Enter** to open the first match, or star the tools you use most.

The app opens in black mode. Use the sun or moon in the header to change the theme. It remembers your choice when local storage is available. Bookmark an open tool to return directly to it, for example [Merge PDFs](https://begonebot.github.io/MunchKit/#merge-pdfs). The URL holds only the tool name.

## Use offline

On the live site choose **Offline use & credits → Save offline copy**, then open the downloaded HTML file in a modern desktop browser. The file includes the JavaScript, fonts, styles and credits. You can also open `docs/index.html` directly from a checkout.

## What's included

- **Images** — Compress, convert, resize, crop, rotate, adjust and watermark photos.
- **PDF** — Merge documents, extract and reorder pages, rotate pages or turn photos into a PDF.
- **Text** — Count words, change case, clean lines, replace text and preview Markdown.
- **Developer** — Format JSON, encode and decode Base64 and URL components, generate UUIDs and convert Unix times.
- **Data and files** — Convert CSV and JSON, compare data sizes, calculate SHA-256 and create ZIP archives.
- **Design and utilities** — Pick colors, build gradients, generate QR codes and passwords, calculate percentages and compare dates.

This first release has 31 tools. Inspired by [Jellykit](https://jellykit.site/), MunchKit is an independent implementation with its own design and a smaller catalog.

## Tips

- Type a query and press **Enter** to open the first match. On the web, use the browser's Back button to return to the results.
- Use the picker or drop files inside a tool. The image tools also accept pasted photos in browsers that expose clipboard images.
- Use the arrows beside files to reorder a PDF merge or photo collection. Check the page count before extracting a range.
- Image previews use up to 1280 pixels on their longest side. Check the displayed output dimensions before downloading. Export uses the selected dimensions, up to 32 megapixels.
- To clear starred and recent tools, open **Offline use & credits**. You can undo the change before closing that panel.

## Privacy and limits

The hosted page makes an initial request to GitHub Pages. The tools process inputs in the tab. No backend, analytics, external scripts or file uploads are needed. Theme, favorites and recent tool names use browser storage when available. Files you export and text you copy are under your control.

Use standard unencrypted PDFs. Forms, signatures and annotations may change in the output. Inspect the result before replacing an original. File selection is limited to 120 MiB per operation and large files may exceed available memory. Image formats and filters depend on the browser. CSV export escapes spreadsheet formulas.

## Development

The PDF engine initializes on the first PDF operation. Its code stays inside the HTML file so the offline copy works without a connection. The build checks for unexpected script dependencies.

Use Node.js 24 or newer and npm.

```sh
npm ci
npm run build
npm test
```

The build bundles the source in `src/` and writes the standalone app and notices into `docs/`. Tests include synthetic PDFs and an offline DOM simulation. Publish from the main branch's docs folder on GitHub Pages. Commit generated files alongside the source.

The app code is MIT licensed. See [credits](docs/credits.txt) for the licenses of bundled dependencies and fonts.

## Research

[Student access to practice tools](research/student-access.md) documents a problem under investigation. MunchRecall is a proposal and is outside the current 31-tool release.
