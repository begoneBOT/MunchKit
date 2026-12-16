# MunchKit

[Open MunchKit](https://begonebot.github.io/MunchKit/) · [Download the HTML file](https://github.com/begoneBOT/MunchKit/raw/refs/heads/main/docs/index.html)

A personal desktop toolbox by Munch. The main app is one HTML file. Optional recognition models are separate downloads. Search with **/**, press **Enter** to open the first match, or star the tools you use most.

The app opens in black mode. Use the sun or moon in the header to change the theme. It remembers your choice when local storage is available. Bookmark an open tool to return directly to it, for example [Merge PDFs](https://begonebot.github.io/MunchKit/#merge-pdfs). The URL holds only the tool name.

## Start with a file

Choose files at the top or drop them onto the homepage. Select a suggested tool to load the same files in their original order. Choose **Clear** to release the selection. Suggestions use short file headers and extensions. A file that looks like a PDF can still fail when opened. Text and CSV are suggested by extension.

In **Image compressor**, enter a maximum in decimal KB for a strict upload limit. Leave it blank for one encoding pass. For JPEG and WebP the quality setting is a ceiling. The compressor tries up to seven quality levels and checks the blob size before download. It preserves the requested dimensions. If the target is impossible, set a smaller width or change format. PNG never uses lossy quality. Re-encoding can remove tags and JPEG cannot preserve transparency. Use MunchTag for credit edits.

The [xfiles catalog](https://xfiles.tech/) inspired the file-first entry and size constraint. MunchKit implements them locally with the existing toolbox, signature reader and browser encoders.

## MunchTag

Open `docs/index.html` and choose **Files → MunchTag**. Drop in one file to inspect available credits, file details, camera and location tags. Add or edit the title, authors, keywords, rating and rights details. **Download copy** embeds your edits in a new JPEG, PNG, WebP, XMP or compatible PDF. Original image data stays intact. Existing EXIF and IPTC fields, including GPS and older credits, can remain.

**Download XMP** saves metadata separately for any file. Keep it beside the original. Files above 120 MiB get basic file information and a separate XMP only. **Raw data → Download report** exports the readable original fields as JSON. Review location and device details before sharing. Metadata alone cannot establish authorship.

## Syscall table

Choose **Developer → Syscall table**. Search by name, decimal or hexadecimal. Expand a match for the entry point and an optional external source link. Export all filtered matches as TSV. This offline reference covers Linux 6.12 MIPS O32 only. It does not execute calls.

Inspired by [W3Challs](https://syscalls.w3challs.com/?arch=mips_o32). The 436 entries in `src/o32.json` use the [Linux O32 table](https://github.com/torvalds/linux/blob/v6.12/arch/mips/kernel/syscalls/syscall_o32.tbl) and [4000 base](https://github.com/torvalds/linux/blob/v6.12/arch/mips/include/uapi/asm/unistd.h). The generic [declarations](https://github.com/torvalds/linux/blob/v6.12/include/linux/syscalls.h) supply simplified argument hints where one matching prototype exists. These can differ from userspace wrapper arguments. Mapped handlers may depend on kernel configuration.

## Use offline

Choose **Offline use & credits → Save offline copy**. Open the downloaded HTML in a current desktop browser. The copy contains the app, fonts and credits. It excludes your files, preferences and study history. Export your sets separately before switching browser profiles. You can also open `docs/index.html` directly.

### Optional downloads

These models load only when you choose the saved pack inside a tool. Save them before going offline. MunchKit checks their size and SHA-256 digest and keeps verified packs in memory until you reload or use **Forget pack**. A downloaded pack stays on disk until you delete it.

| Pack | What it adds | What to check |
| --- | --- | --- |
| [OCR · 5.2 MiB](https://begonebot.github.io/MunchKit/MunchKit-OCR.pack) | [Image and PDF OCR](https://begonebot.github.io/MunchKit/#image-and-pdf-ocr) reads English, Hindi or both. Up to 12 pages at a time. | Check names, numbers and line breaks in the editable output. JSON contains the original readings. |
| [Vision · 11.4 MiB](https://begonebot.github.io/MunchKit/MunchKit-Vision.pack) | [Remove backgrounds](https://begonebot.github.io/MunchKit/#background-remover), [detect objects](https://begonebot.github.io/MunchKit/#object-detector) or [enlarge a small image 3×](https://begonebot.github.io/MunchKit/#upscale-image). | Check edges, labels and reconstructed details. The detector knows 80 categories. |
| [Voice · 31.9 MiB](https://begonebot.github.io/MunchKit/MunchKit-Voice.pack) | [Transcribe audio and video](https://begonebot.github.io/MunchKit/#transcribe-audio-video) using multilingual Whisper tiny. Edit passages, save TXT, SRT or VTT, or print a PDF. | Use a browser-readable track up to 5 minutes and 64 MiB. Compare the draft and approximate timestamps with the recording. |

## What’s included

Use the category buttons or search for a task. Try **PDF to JPG**, **compress PDF to 100 KB**, **Excel to JSON**, **sort lines**, **circle crop** or **Hindi OCR**. Press Enter to open the first match with the matching format or settings. Nothing is exported until you choose an action.

- **Study and math** include [MunchRecall](https://begonebot.github.io/MunchKit/#munchrecall), [MunchCalc](https://begonebot.github.io/MunchKit/#munchcalc), loan schedules, ratios, units and date calculations.
- **Images** include a batch converter, contact sheets, crops, frames, photo effects, print dimensions, signatures, animated GIFs, a PNG optimizer and [metadata tools](https://begonebot.github.io/MunchKit/#munchtag).
- **PDF and Office** include a viewer, page organizer, booklet layout, text and image extraction, annotations, forms, comparison, compression, passwords and document conversions. [Document scanner](https://begonebot.github.io/MunchKit/#document-scanner) straightens selected photos and checks the size of a combined PDF.
- **Audio and video** include trimming, tempo and pitch, waveform and spectrogram views, noise reduction, caption editing, screen recording, stabilization and two-recording sync. [Remux video](https://begonebot.github.io/MunchKit/#remux-video) moves compatible tracks between MKV, WebM, MP4 and MOV without re-encoding.
- **Text and data** include [word and special character counts](https://begonebot.github.io/MunchKit/#word-counter), document previews, differences, cleaning, CSV checks, Excel and JSON conversion.
- **Files and developer tools** include file comparison, checksums, ZIP creation and extraction, batch rename, local encryption, formatting, regular expressions, URL inspection and the Linux reference.
- **Design and utilities** include color contrast and palettes, CSS effects, QR codes and the customizable password and passphrase generator.

The [catalog fixture](tests/catalog.json) lists every card. Several related actions live in one editor. [Jellykit](https://jellykit.site/) and [xfiles](https://xfiles.tech/) provided inspiration for MunchKit’s original implementation.

### File and format limits

- **PDF** tools have individual limits. Most viewers and converters take up to 16 MiB. Rewriting can affect forms and signatures. Compress PDF and Mask PDF create image-only pages. Check every page before sharing. Annotation and visual signatures do not redact underlying content.
- **Passwords** apply to a new PDF copy. Only change or remove a password you know on an unrestricted PDF you can edit. Restrictions on new copies depend on reader support. File and text encryption use a separate MunchKit AES-GCM format with a random salt and IV. Keep the passphrase and original extension separately.
- **Office** conversions are purpose-specific. DOC and DOCX yield editable body paragraphs. Review hidden or tracked text before export. The PDF output uses Western European fonts. PDF to Word reflows text, slides contain page images and table extraction needs review. Excel export reads stored cell values without calculating formulas. CSV output escapes formula-like cells.
- **Pictures** can lose EXIF, location and credit fields when re-encoded. Use MunchTag when you need to preserve the image stream and edit attribution. PNG compressor supports non-interlaced still PNGs up to 8 bits per channel, 6 megapixels and 24 MiB. Reducing the palette or dimensions requires explicit selection.
- **Media** format support depends on the browser and codecs. Short media edits run in real time. Keep the tab visible and check playback before relying on an export. Camera, microphone and screen recording need explicit browser permission. Read-aloud uses available local speech voices.
- **Size targets** in KB and MB are decimal. PDF compression uses binary KiB. Search rounds down when converting a decimal ceiling to whole KiB. An impossible size request can fail and require lower dimensions or a different output format.

## Study with MunchRecall

Open [MunchRecall](https://begonebot.github.io/MunchKit/#munchrecall) and choose **Try 6 cards**. Choose a mode and start studying. On the first pass, mark one card as missed, finish the round, then retry it. The results distinguish what you knew at first from what you corrected.

| To do this | Use |
| --- | --- |
| Organize by class | Name your set and type or choose a class. **New set** keeps previous sets. Search by class or title in the sidebar, then select a set and choose **Resume**. |
| Import from Quizlet | On the web, [export your own set](https://help.quizlet.com/hc/en-us/articles/360034345672-Exporting-your-sets). Choose **Copy text**, then use MunchRecall’s **Quizlet** tab. Pick the same separators, check the preview and choose **Import set**. The default is a tab between sides and a new line between cards. If text contains a separator, pick a distinct custom separator in both tools. Quizlet exports exclude images. |
| Bring your own material | Paste two columns from a spreadsheet. Or type one pair per line, such as `Capital of Japan :: Tokyo`. Open CSV, TSV and TXT files with **Open file**. There is no account connection. |
| Include a diagram or handwritten answer | Choose **Add card**. Attach a screenshot of each side and crop it. For a PDF, take a screenshot of the relevant area first. Picture answers are self-graded. |
| Practice by keyboard | Space reveals a flashcard, Left marks it missed and Right marks it correct. Use number keys for multiple choice. Enter checks a written answer. You can correct the grade yourself. |
| Listen | **Listen** appears when the browser reports a local speech voice. It reads the visible side only. |
| Save for tomorrow | **Save set** downloads a JSON file with the class, cards, completed grades and review date. Choose **New set** and **Open file** to restore it as a separate set. |
| Keep the first mistakes | **Save missed set** saves a fresh deck of the original misses, including those you later corrected. Text-only misses can also be downloaded as CSV. Choose JSON for an exact backup. |
| Practice on paper | **Print practice test** opens the browser print dialog. Print or save as PDF. The answer key starts on a separate page. |

Wait for **Saved in this browser**. MunchRecall autosaves each set, drafts, pictures and completed grades in IndexedDB. When upgrading from a single set, look under **Unfiled**. Reopen it in the same browser profile and choose **Resume**. Written drafts stay in the browser. Revealed answers reset until graded. **Review first misses** lets you revisit mistakes the next day, even after correcting them. Use **Append image** for two-part screenshots.

On shared computers remove each set with **Delete set** and use **Clear draft** or **Cancel** on unfinished work. Use one tab for edits. A stale tab will warn you instead of overwriting newer work. Private browsing, clearing site data or unavailable storage can erase progress. Use **Save set** for a separate backup. The offline HTML download contains the app alone. Save your study file separately. Its contents are readable by anyone with access to that file.

Each set can hold 500 cards, 4,000 characters per side and 8 MiB of encoded pictures. Source images must be JPG, PNG or WebP up to 12 MiB and 32 megapixels. The editor scales pictures to at most 1,550 pixels on the long edge. Check fine details before relying on the result.

## MunchCalc

In **Calculate**, enter `sin(π/2)` in radians or `sin(90)` in degrees. **2nd** exposes inverse trig, powers of ten, exponential and cube root. Use `^` for exponentiation, `!` for integer factorials and `%` for division by 100. **Ans** reuses the last result. Calculations run locally using a bounded arithmetic parser.

In **Y=**, enter `x^2-4` and `2x`. Choose **Graph** and trace at x = 2 for 0 and 4. Zoom and pan with the controls below the graph. **Table** uses the same expressions with editable starting value and step. A dash means the result is undefined or out of range. Graphs use sampled real values and can miss narrow features or discontinuities. This is an independent calculator with a subset of graphing-calculator functions.

## Word counter

Paste text or select a passage to update the counters. Whitespace separates words. Characters use Unicode code points, so a composite emoji may count as several. Special characters include punctuation and symbols, with up to 24 frequent symbols listed. Blank lines separate paragraphs. Sentence counts are estimates, especially on long texts. Reading time rounds up at 220 words per minute. **Copy** and **Download** export the counts for the current selection or the full text.

## Password generator

Switch between passwords and passphrases. Adjust character groups, minimum counts, length, ambiguous characters, word count, capitalization, digits and separators. The generator uses Web Crypto and a built-in 256-word list. It never autosaves generated values. Copy sends the value to your clipboard.

## Tips

- Type a query and press **Enter** to open the first match. On the web, use the browser's Back button to return to the results.
- Use the picker or drop files inside a tool. The image tools also accept pasted photos in browsers that expose clipboard images.
- Use the arrows beside files to reorder a PDF merge or photo collection. Check the page count before extracting a range.
- Image previews use up to 1280 pixels on their longest side. Check the displayed output dimensions before downloading. Export uses the selected dimensions, up to 32 megapixels.
- To clear starred and recent tools, open **Offline use & credits**. You can undo the change before closing that panel.

## Privacy and limits

The hosted page loads from GitHub Pages. Optional downloads and external reference links open only when you choose them. Tools process files in the tab. The app has no backend, tracking, cloud inference or file uploads. Theme, favorites and recent tool names use browser storage when available. Files you export and text you copy are under your control.

Use trusted files. Keep originals and check the new copies. Most operations accept at most 120 MiB total. Individual tools can impose smaller limits. Private or local-file browsing can limit persistent storage.

## Development

The [study module guide](src/study/README.md) describes the data model and browser checks.

PDF, audio, animation and image engines are embedded as compressed resources. The app unpacks them on demand. Network connections are blocked by the content security policy. The normal build assembles OCR from pinned npm assets and verifies prebuilt optional downloads against checked-in digests.

Use Node.js 24 or newer and npm.

```sh
npm ci
npm run build
npm test
```

The build bundles the source in `src/` and writes the standalone app and notices into `docs/`. Tests include synthetic PDFs and an offline DOM simulation. Publish from the main branch's docs folder on GitHub Pages. Commit generated files alongside the source.

Run `npm run test:browser` with desktop Chrome and the matching Playwright WebKit build installed. Browser tests use disposable offline contexts and synthetic files. They open the entire catalog and verify downloads and privacy. To install Playwright WebKit separately, use `npx playwright-core install webkit`.

To reproduce optional model packs deliberately, see [Vision](scripts/build-vision.mjs) and [Voice](scripts/build-transcript.mjs). Both support an explicit `--fetch` for pinned public assets. The regular build does not fetch models. OCR, vision and speech packs include their own notices.

## Credits

MunchKit’s original code is MIT licensed. Third-party components retain their licenses, recorded in [credits](docs/credits.txt) or in the relevant pack. The app uses the [LAME](https://lame.sourceforge.io/) MP3 encoder through [@breezystack/lamejs 1.2.7](https://www.npmjs.com/package/@breezystack/lamejs/v/1.2.7), licensed under [LGPL 3.0](licenses/LGPL-3.0.txt) with [GPL 3.0](licenses/GPL-3.0.txt).

- [JavaScript encoder source and build files](docs/lamejs-1.2.7-source.zip) come from the [exact upstream revision](https://github.com/shijinyu/lamejs/tree/1fb0ef5fa177413107e2e107d054a9b994e3f79c). The bundled ES module is unmodified. You can modify, debug and replace this module. After installing MunchKit dependencies, replace `node_modules/@breezystack/lamejs/dist/lamejs.js` with a compatible build, run `npm run build` and open the rebuilt HTML. The source package builds with pnpm and Vite.
- The remux worker uses [Mediabunny 1.66.8](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz). Its unmodified source is under MPL 2.0. See [the notice](src/remux/NOTICE.txt).

## Research

[Student access to practice tools](research/student-access.md) records the original proposal and free alternatives. The first implementation focuses on portable practice sets and first-round misses. Student demand remains unmeasured.
