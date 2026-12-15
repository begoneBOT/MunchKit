# MunchKit

[Open MunchKit](https://begonebot.github.io/MunchKit/) · [Download the HTML file](https://github.com/begoneBOT/MunchKit/raw/refs/heads/main/docs/index.html)

A personal toolbox that fits in one HTML file. Search with **/**, press **Enter** to open the first match, or star the tools you use most.

The app opens in black mode. Use the sun or moon in the header to change the theme. It remembers your choice when local storage is available. Bookmark an open tool to return directly to it, for example [Merge PDFs](https://begonebot.github.io/MunchKit/#merge-pdfs). The URL holds only the tool name.

## Start with a file

Open `docs/index.html`. Choose files at the top or drop them onto the homepage. Select a suggested tool to load the same files in their original order. Choose **Clear** to release the selection. Suggestions use short file headers and extensions. A file that looks like a PDF can still fail when opened. Text and CSV are suggested by extension.

In **Image compressor**, enter a maximum in decimal KB for a strict upload limit. Leave it blank for one encoding pass. For JPEG and WebP the quality setting is a ceiling. The compressor tries up to seven quality levels and checks the blob size before download. It preserves the requested dimensions. If the target is impossible, set a smaller width or change format. PNG never uses lossy quality. Re-encoding can remove tags and JPEG cannot preserve transparency. Use MunchTag for credit edits.

The [xfiles catalog](https://xfiles.tech/) inspired the file-first entry and size constraint. MunchKit implements them locally with the existing toolbox, signature reader and browser encoders.

## MunchTag

Open `docs/index.html` and choose **Files → MunchTag**. Drop in one file to inspect available credits, file details, camera and location tags. Add or edit the title, authors, keywords, rating and rights details. **Download copy** embeds your edits in a new JPEG, PNG, WebP, XMP or compatible PDF. Original image data stays intact. Existing EXIF and IPTC fields, including GPS and older credits, can remain.

**Download XMP** saves metadata separately for any file. Keep it beside the original. Files above 120 MiB get basic file information and a separate XMP only. **Raw data → Download report** exports the readable original fields as JSON. Review location and device details before sharing. Metadata alone cannot establish authorship.

## Syscall table

Choose **Developer → Syscall table**. Search by name, decimal or hexadecimal. Expand a match for the entry point and an optional external source link. Export all filtered matches as TSV. This offline reference covers Linux 6.12 MIPS O32 only. It does not execute calls.

Inspired by [W3Challs](https://syscalls.w3challs.com/?arch=mips_o32). The 436 entries in `src/o32.json` use the [Linux O32 table](https://github.com/torvalds/linux/blob/v6.12/arch/mips/kernel/syscalls/syscall_o32.tbl) and [4000 base](https://github.com/torvalds/linux/blob/v6.12/arch/mips/include/uapi/asm/unistd.h). The generic [declarations](https://github.com/torvalds/linux/blob/v6.12/include/linux/syscalls.h) supply simplified argument hints where one matching prototype exists. These can differ from userspace wrapper arguments. Mapped handlers may depend on kernel configuration.

## Use offline

On the live site choose **Offline use & credits → Save offline copy**, then open the downloaded HTML file in a modern desktop browser. The file includes the JavaScript, fonts, styles and credits. You can also open `docs/index.html` directly from a checkout.

## What's included

- **Study** — [MunchRecall](https://begonebot.github.io/MunchKit/#munchrecall) turns study lists and screenshots into flashcards, written quizzes, multiple-choice rounds and printable tests.
- **Math** — [MunchCalc](https://begonebot.github.io/MunchKit/#munchcalc) has a scientific keypad, three function plots, tracing and a value table.
- **Images** — Compress, convert, resize, crop, rotate, adjust and watermark photos.
- **PDF** — Merge documents, extract and reorder pages, rotate pages or turn photos into a PDF.
- **Text** — [Count words and special characters](https://begonebot.github.io/MunchKit/#word-counter), generate URL slugs, number lines, change case, clean lines, replace text and preview Markdown.
- **Developer** — Format JSON, encode and decode Base64 and URL components, generate UUIDs and convert Unix times.
- **Data and files** — Convert CSV and JSON, compare data sizes, calculate SHA-256 and create ZIP archives.
- **Design and utilities** — Pick colors, build gradients, generate QR codes and passwords, calculate percentages and compare dates.

The toolkit contains 37 tools. Inspired by [Jellykit](https://jellykit.site/), MunchKit is an independent implementation with its own design and a smaller catalog.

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

The hosted page makes an initial request to GitHub Pages. The tools process inputs in the tab. No backend, analytics, external scripts or file uploads are needed. Theme, favorites and recent tool names use browser storage when available. Files you export and text you copy are under your control.

Use standard unencrypted PDFs. Forms, signatures and annotations may change in the output. Inspect the result before replacing an original. File selection is limited to 120 MiB per operation and large files may exceed available memory. Image formats and filters depend on the browser. CSV export escapes spreadsheet formulas.

## Development

The [study module guide](src/study/README.md) describes the data model and browser checks.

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

[Student access to practice tools](research/student-access.md) records the original proposal and free alternatives. The first implementation focuses on portable practice sets and first-round misses. Student demand remains unmeasured.
