# MunchKit

[Open MunchKit](https://munchai.com/kit/) · [GitHub Pages](https://begonebot.github.io/MunchKit/) · [Download the HTML file](https://github.com/begoneBOT/MunchKit/releases/download/desktop-v1/MunchKit.html) · [Offline ZIP with five optional packs](https://github.com/begoneBOT/MunchKit/releases/download/desktop-v1/MunchKit-191-offline.zip)

A personal desktop toolbox by Munch. The main app is one HTML file. Optional model and decoder packs are separate downloads. Search with **/**, press **Enter** to open the first match, or star the tools you use most.

The app opens in black mode. Use the sun or moon in the header to change the theme. It remembers your choice when local storage is available. Bookmark an open tool to return directly to it, for example [Merge PDFs](https://begonebot.github.io/MunchKit/#merge-pdfs). The URL holds only the tool name.

If a download does not start, use **Save again** next to the close button. It saves the last file prepared by that tool. Check the filename before retrying. Closing the tool clears the retry link. The standalone HTML has a separate retry link at the top of the home page.

## Start with a file

For tools with more than one file picker, drop each file on the field where it belongs. Image tools only offer WebP encoding when the browser can produce it. On Firefox for macOS, choose **WebP (ZIP)** and unzip the result to get the WebP image. This avoids a missed download observed with direct WebP links. Choose PNG to keep transparency. JPEG gives transparent areas a white background.

Choose files at the top or drop them onto the homepage. Select a suggested tool to load the same files in their original order. Choose **Clear** to release the selection. Suggestions use short file headers and extensions. A file that looks like a PDF can still fail when opened. Text and CSV are suggested by extension.

In **Image compressor**, enter a maximum in decimal KB for a strict upload limit. Leave it blank for one encoding pass. For JPEG and WebP the quality setting is a ceiling. The compressor tries up to seven quality levels and checks the blob size before download. It preserves the requested dimensions. If the target is impossible, set a smaller width or change format. PNG never uses lossy quality. Re-encoding can remove tags and JPEG cannot preserve transparency. Use MunchTag for credit edits.

For a single recording or picture, [Media converter](https://begonebot.github.io/MunchKit/#media-converter) offers output choices after inspecting the file header. Choose a format, then review the settings in the suggested tool. Copying tracks keeps the original compression and checks the container first. Re-encoding needs a browser that can play the source.

The [xfiles catalog](https://xfiles.tech/) inspired the file-first entry and size constraint. MunchKit implements them locally with the existing toolbox, signature reader and browser encoders.

## MunchTag

Open `docs/index.html` and choose **Files → MunchTag**. Drop in one file to inspect available credits, file details, camera and location tags. Add or edit the title, authors, keywords, rating and rights details. **Download copy** embeds your edits in a new JPEG, PNG, WebP, XMP or compatible PDF. Original image data stays intact. Existing EXIF and IPTC fields, including GPS and older credits, can remain.

**Download XMP** saves metadata separately for any file. Keep it beside the original. Files above 120 MiB get basic file information and a separate XMP only. **Raw data → Download report** exports the readable original fields as JSON. Review location and device details before sharing. Metadata alone cannot establish authorship.

## Syscall table

Choose **Developer → Syscall table**. Search by name, decimal or hexadecimal. Expand a match for the entry point and an optional external source link. Export all filtered matches as TSV. This offline reference covers Linux 6.12 MIPS O32 only. It does not execute calls.

Inspired by [W3Challs](https://syscalls.w3challs.com/?arch=mips_o32). The 436 entries in `src/o32.json` use the [Linux O32 table](https://github.com/torvalds/linux/blob/v6.12/arch/mips/kernel/syscalls/syscall_o32.tbl) and [4000 base](https://github.com/torvalds/linux/blob/v6.12/arch/mips/include/uapi/asm/unistd.h). The generic [declarations](https://github.com/torvalds/linux/blob/v6.12/include/linux/syscalls.h) supply simplified argument hints where one matching prototype exists. These can differ from userspace wrapper arguments. Mapped handlers may depend on kernel configuration.

## Use offline

For the [desktop v1 release](https://github.com/begoneBOT/MunchKit/releases/tag/desktop-v1), open `MunchKit.html` directly or extract the offline ZIP first. The ZIP includes the OCR, compact vision, voice, narration and legacy video packs. Vision Max is a separate download.

Choose **Offline use & credits → Save offline copy**. Open the downloaded HTML in a current desktop browser. The copy contains the app, fonts and credits. It excludes your files, preferences and study history. Export your sets separately before switching browser profiles. You can also open `docs/index.html` directly.

### Optional downloads

Save the packs you want before going offline. Choose the downloaded file in the corresponding tool. MunchKit checks its size and SHA-256 digest locally. Reloading the page clears all loaded packs. The legacy video decoder requires its ZIP each time you open the tool. A downloaded pack stays on disk until you delete it.

| Pack | What it adds | What to check |
| --- | --- | --- |
| [OCR · 5.2 MiB](https://begonebot.github.io/MunchKit/MunchKit-OCR.pack) | [Image and PDF OCR](https://begonebot.github.io/MunchKit/#image-and-pdf-ocr) reads English, Hindi or both. Up to 12 pages at a time. | Check names, numbers and line breaks in the editable output. JSON contains the original readings. |
| [Vision Max · 738 MiB](https://github.com/begoneBOT/MunchKit/releases/download/vision-max-v1/MunchKit-Vision-Max.pack) | [Remove backgrounds](https://begonebot.github.io/MunchKit/#background-remover), [detect objects](https://begonebot.github.io/MunchKit/#object-detector) and [enlarge images in full color](https://begonebot.github.io/MunchKit/#upscale-image) at 2× or 4×. Includes all compact models. | Select once per tab. Check cutouts, labels and newly reconstructed detail. Larger models need more memory and time. |
| [Vision · 11.4 MiB](https://begonebot.github.io/MunchKit/MunchKit-Vision.pack) | [Remove backgrounds](https://begonebot.github.io/MunchKit/#background-remover), [detect objects](https://begonebot.github.io/MunchKit/#object-detector) or [enlarge a small image 3×](https://begonebot.github.io/MunchKit/#upscale-image). | Check edges, labels and reconstructed details. The detector knows 80 categories. |
| [Narration · 2.5 MiB](https://begonebot.github.io/MunchKit/MunchKit-Narration.pack) | [Text to speech](https://begonebot.github.io/MunchKit/#text-to-speech) and [PDF read aloud](https://begonebot.github.io/MunchKit/#pdf-read-aloud) can save a US English WAV. | Up to 6,000 characters or 10 minutes. Review names, accents and numbers. Scans need OCR first. |
| [Legacy video · 505 KiB](https://begonebot.github.io/MunchKit/munchkit-legacy-video-v1.zip) | [AVI and WMV to MP4](https://begonebot.github.io/MunchKit/#avi-and-wmv-to-mp4) converts supported progressive MJPEG, MPEG-4 Part 2 or Windows Media clips. | Leave the ZIP intact. Up to 32 MiB, five minutes and 1920 × 1080. H.264 and AAC depend on your browser. |
| [Voice · 31.9 MiB](https://begonebot.github.io/MunchKit/MunchKit-Voice.pack) | [Transcribe audio and video](https://begonebot.github.io/MunchKit/#transcribe-audio-video) using multilingual Whisper tiny. Edit passages, save TXT, SRT or VTT, or print a PDF. | Use a browser-readable track up to 5 minutes and 64 MiB. Compare the draft and approximate timestamps with the recording. |

### Using Vision Max

Download **MunchKit-Vision-Max.pack** above and keep the file intact. Open one of the three image tools in the current version of MunchKit. Choose a photo, select the pack and wait for verification. You can switch tools without reselecting the pack. **Forget pack** releases it from the tab. Older offline HTML copies need an update to recognize Max.

- **Background remover** runs a second check at Maximum detail. Compare **Main subject** with **Keep more** if part of a group is missing. **Mask** shows exactly where the model would keep pixels. Review hair and gaps against a solid fill.
- **Object detector** offers three model sizes, the same 80 categories and a score threshold. For photos longer than 640 pixels, select **Maximum detail** or **Balanced**, then **Scan → Include small objects**. This checks the full scene and up to 16 overlapping close-ups. It can take longer, particularly on CPU. Check labels and repeated objects before downloading the PNG or JSON. Coordinates refer to the original picture.
- **Upscale image** starts with Natural. Compare Texture if you want a different reconstruction. Use **2×** for a 1920 × 1080 photo to get 3840 × 2160. Inputs can be up to 4 MP and 3200 px per side at 2×, or 1 MP and 1600 px per side at 3× and 4×. Select **Compare detail** and drag the divider. **AI detail** changes the full PNG without rerunning the model. Try 25% for photos, 100% for graphics or 0% for the browser’s standard enlargement. The divider and position sliders affect only the preview. Check faces and small type before saving. Upscaling can invent detail.

Automatic processing tries the graphics processor when available. Choose CPU only if needed. Quick uses the compact models. The page reads the selected file in slices and keeps inference local. See [quality measurements and model sources](research/vision-quality.md).

If a download is missing, leave the tool open, wait a second and choose **Save again**. The retry link keeps the most recent result until you close the tool or create another file.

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

### Choose the right editor

| Task | Where to start | What the copy contains |
| --- | --- | --- |
| Correct a visible line or fill a blank | [PDF editor](https://begonebot.github.io/MunchKit/#pdf-editor) | Pick a simple horizontal line or drag a region. Position the replacement and check each page. The output is a new image-only PDF with no selectable text or live links. |
| Add comments and highlights | [Annotate PDF](https://begonebot.github.io/MunchKit/#annotate-pdf) | Text labels, highlights, boxes and sticky notes on the document. |
| Finish a form | [Flatten PDF forms](https://begonebot.github.io/MunchKit/#flatten-pdf-forms) | Form fields only keeps the page text. Image-only pages includes visible markup but drops searchable text, links and popup comments. |
| Prepare several images | [Batch image converter](https://begonebot.github.io/MunchKit/#batch-image-converter) | Apply a rotation, mirror or center crop to up to 60 images. Preview the first image and export successful conversions as a ZIP or one PDF. |
| Fit an application photo | [Print photo](https://begonebot.github.io/MunchKit/#print-photo) | Enter the dimensions, DPI and KB limit from your form. Add an optional name and date or fit a signature on white. Review the actual crop and output size. Presets describe dimensions only. |
| Share a screenshot | [Picture frame](https://begonebot.github.io/MunchKit/#picture-frame) | Choose Browser under Shape for a light or dark window. The address is a label and never opens a page. |
| Make a beat | [Music sequencer](https://begonebot.github.io/MunchKit/#music-sequencer) | Set the tempo, program 16 steps and export up to eight bars of WAV audio. |
| Save a ringtone | [Ringtone maker](https://begonebot.github.io/MunchKit/#ringtone-maker) | Trim 0.25 to 29.8 seconds and add fades. WAV and MP3 work locally. M4R requires an AAC encoder. Phone installation is outside the desktop workflow. |

### File and format limits

- **PDF** tools have individual limits. Most viewers and converters take up to 16 MiB. Rewriting can affect forms and signatures. PDF editor, Compress PDF, Mask PDF and image-only flattening create page images. PDF editor and image-only flattening take up to 40 pages, 16 MiB in and 48 MiB out. Check the result before sharing. Treat edits, visual signatures and annotations as presentation changes. Use a dedicated redaction workflow for confidential content.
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
| Save for tomorrow | **Save set** downloads a JSON file with the class, cards, completed grades and review date. Choose **New set** and **Open file** to restore it as a separate set. Unsubmitted answers and incomplete cards stay out of this export. |
| Recover unsaved work | When two tabs conflict, choose **Keep as new set** to keep both versions. **Download private recovery** saves the current set with unfinished answers, drafts and pictures. Keep this file private. Restore the JSON with **Open file**. |
| Keep the first mistakes | **Save missed set** saves a fresh deck of the original misses, including those you later corrected. Text-only misses can also be downloaded as CSV. Choose JSON for an exact backup. |
| Practice on paper | **Print practice test** opens the browser print dialog. Print or save as PDF. The answer key starts on a separate page. |

Wait for **Saved in this browser**. MunchRecall autosaves each set, drafts, pictures and completed grades in IndexedDB. When upgrading from a single set, look under **Unfiled**. Reopen it in the same browser profile and choose **Resume**. Written drafts stay in the browser. Revealed answers reset until graded. **Review first misses** lets you revisit mistakes the next day, even after correcting them. Use **Append image** for two-part screenshots.

On shared computers remove each set with **Delete set** and use **Clear draft** or **Cancel** on unfinished work. Use one tab for edits. A stale tab will warn you instead of overwriting newer work. Private browsing, clearing site data or unavailable storage can erase progress. Use **Save set** for a separate backup. The offline HTML download contains the app alone. Save your study file separately. Its contents are readable by anyone with access to that file.

Each set can hold 500 cards, 4,000 characters per side and 8 MiB of encoded pictures. Source images must be JPG, PNG or WebP up to 12 MiB and 32 megapixels. The editor scales pictures to at most 1,550 pixels on the long edge. Check fine details before relying on the result.

## MunchCalc

Open the [handheld layout](https://begonebot.github.io/MunchKit/?layout=handheld#munchcalc) for a display above the keypad, or the [wide desktop layout](https://begonebot.github.io/MunchKit/?layout=wide#munchcalc) for more room beside it. When you launch from the toolbox, Handheld opens on screens at least 960 browser pixels tall. Shorter screens start in Wide. Use the layout switch anytime. Choose Wide when browser zoom leaves fewer than 540 pixels of height. **Expand display** temporarily hides the keypad and **Show keypad** restores it.

Use **Mode** for angles, graph type, precision, complex results and textbook or plain notation. The up and down arrows move between settings. Left and right pick an option. Press **Enter** to select it and **Done** to return. The **RAD / DEG** button changes the angle mode directly.

| Goal | Steps |
| --- | --- |
| Calculate | Type or click keys. **Enter** evaluates and closes unfinished trailing parentheses. Try `sin(π/2)` in radians or `sin(90)` in degrees. **↑** and **↓** recall recent entries. |
| Use shortcuts | **2nd** selects a blue label and **Alpha** selects a green one. **2nd → Alpha** locks letters. Press **Alpha** to unlock. F1–F5 select the graph keys and F6/F7 select 2nd/Alpha. |
| Enter fractions and calculus | **Alpha → Y=** opens fraction templates. **Alpha → Window** guides you through expressions such as `nDeriv(x²,x,3)` and `fnInt(x²,x,0,3)`. |
| Plot and compare | Use **Y=** for up to 10 functions, 6 parametric pairs, 6 polar equations or 3 sequences. Try `x²−4` and `2x`. **Graph → Split** pairs the curve with the selected table row. **Alpha → Trace** inserts saved functions such as `Y1(3)`. |
| Graph intervals and inequalities | In **Y=**, select Y1–Y10 and choose **Piecewise**. Up to 10 conditions are evaluated in order. Leave Otherwise empty to show gaps. Change the relation beside a function to shade one side. **Change shading** switches between individual regions, union and intersection. |
| Inspect a graph | **Zoom → 6** restores the standard window. **2nd → Trace** opens graph calculations. Select **1** for a value, **2** for a zero, **3 / 4** for minimum or maximum, **5** for an intersection or **6 / 7** for a derivative or integral when available. **2nd → Zoom** adjusts styles, axes and grid. **2nd → Prgm** opens drawing tools. Save the graph as PNG or SVG or the table as CSV. |
| Explore a sequence | In **Y= → Sequence**, enter a recurrence and initial value. **Cobweb and phase plots** pairs terms, traces points and exports the plot as SVG or values as CSV. |
| Work with data | **Stat** includes 11 regression choices. **2nd → Stat** edits six lists of up to 999 values. Name a list and use it in an expression such as `mean(∟HEIGHT)`. **2nd → Y=** opens three plot configurations. **2nd → Vars** opens distributions. **2nd → x⁻¹** opens matrices up to 20 × 20, row operations and transfers to or from lists. |
| Reuse an answer | Use **2nd → (−)** for Ans. Enter `{1,2}`, then **× 2 Enter** for `{2,4}`. Store a list with `Ans→L1`. Lists in the same expression need equal lengths. Matrices support operations such as `det(Ans)`, `Ans×2` and `Ans+[A]`. |
| Solve for a letter | **Alpha → Enter** finds isolated real roots between bounds. For `V=I×R`, choose R, enter 10 for V and 2 for I, then solve. Select the result to store it. |
| Keep work | Store a value with **5 → STO→ → Alpha → Math → Enter** for `5→A`. **2nd → STO→** recalls a stored value. **2nd → + → Save memory** exports Ans, variables, named lists, matrices, equations, plot settings, window bounds and modes. Load the JSON through the same menu. |

### Apps

Press **Apps**, then a number or letter. To enter A or B on the keypad, use **Alpha → Math** or **Alpha → Apps**.

| Keys | Tools |
| --- | --- |
| 1, 2, 3 | Finance, polynomial roots through degree 8 and systems of 2–6 linear equations |
| 4, 5 | Unit conversions and programs using a subset of BASIC |
| 6, 7 | Conics and graph transformations. Use **Open graph**, then **Y= → Restore previous equations** to recover the previous equations. |
| 8, 9 | Probability simulations with coins, dice, cards or a spinner, and a spreadsheet with cells A1–F40 |
| 0, A, B | Periodic table and formula mass, interactive geometry, and science tools for vectors, significant figures and constants |

MunchCalc keeps work in the current tab when you switch tools. Reloading clears it. Drawings, app work, programs, calculation history and unfinished input are excluded from memory JSON. Save history as CSV and programs as TXT. The spreadsheet exports calculated values as CSV. Keep formulas separately. The offline app download excludes personal work.

Calculations use floating-point arithmetic. Graphs and solvers sample functions and can miss narrow features or closely spaced roots. A dash indicates a result outside the supported domain. Programs stop after 5,000 steps. The calculator has its own parser, drawing code and file formats. It does not run TI firmware, native calculator applications or device program files, and it does not communicate with physical calculators.

MunchCalc is an independent MunchKit tool. References include Texas Instruments’ [keyboard map](https://education.ti.com/html/webhelp/EG_TI84PlusCEOLC/EN/Content/EG_GSGuide/M_Map/KB_Key_Map_PC.HTML), [shortcut menu guide](https://education.ti.com/html/webhelp/eg_ti84plusce/en/content/eg_gsguide/m_keyboard_basics/kb_use_shortcut_menus.HTML) and [calculator specifications](https://education.ti.com/en/products/online-calculators/ti-84ce-online-calc/specifications). The periodic table uses [CIAAW abridged atomic weights](https://ciaaw.org/abridged-atomic-weights.htm) where defined. Science constants use [NIST CODATA 2022](https://physics.nist.gov/cuu/Constants/Table/allascii.txt).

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

GitHub Pages serves the public app and the portfolio mirror. Each address has a separate local study library. To move a set with its progress, use **Save set** at the first address and **New set → Open file** at the second. Optional downloads and external reference links open only when you choose them. Every tool works without an account. Tools process files in the tab, with no tracking, cloud inference or file uploads. Theme, favorites and recent tool names use browser storage when available. Files you export and text you copy are under your control.

Phone sign-in is off by default. On a configured hosted build, **Sign in → Send code** shares your number with Supabase and its SMS provider to find or create an account and text a code. **Verify and sign in** sends the code to Supabase. The app checks that the returned session belongs to the confirmed number. Signing in does not sync files or progress. MunchKit keeps the session in memory until expiry, reload or sign-out. **Account → Sign out** also requests [revocation of the current session](https://supabase.com/docs/guides/auth/signout). It leaves other sessions and local work alone.

Use trusted files. Keep originals and check the new copies. Most operations accept at most 120 MiB total. Individual tools can impose smaller limits. Private or local-file browsing can limit persistent storage.

## Development

The [study module guide](src/study/README.md) describes the data model and browser checks.

PDF, audio, animation and image engines are embedded as compressed resources. The app unpacks them on demand. The default build and saved offline copies block network connections through the content security policy. The normal build assembles OCR from pinned npm assets and verifies prebuilt optional downloads against checked-in digests.

Use Node.js 24 or newer and npm.

```sh
npm ci
npm run build
npm test
```

The build bundles the source in `src/` and writes the standalone app and notices into `docs/`. Tests include synthetic PDFs and an offline DOM simulation. Publish from the main branch's docs folder on GitHub Pages. Commit generated files alongside the source.

After a guest build, run `node scripts/package-offline.mjs MunchKit-191-offline.zip` to create a new desktop bundle. The packager checks the local documentation links, adds a SHA-256 manifest and reads back every archived file before writing the ZIP.

The checked-in [link preview](docs/munchkit.png) is for apps that display shared links. Opening MunchKit does not request the image. Run `node scripts/render-share.mjs` with desktop Chrome installed to refresh it after branding or catalog changes. Run `node build.js --portfolio` in a separate build directory for the portfolio mirror. This sets the two Open Graph addresses and wraps the published notices in [Cloudflare’s email protection exception](https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/). That keeps the original credit text intact without an external decoding script. The default build uses GitHub Pages.

Run `npm run test:browser` with desktop Chrome and the matching Playwright WebKit build installed. Install additional engines with `npx playwright-core install webkit firefox`. Use `MK_BROWSERS=chromium,webkit,firefox npm run test:browser` for all three. Tests use disposable browser contexts and synthetic files. They open every tool, check the calculator’s 50 keys at 15 desktop sizes in Wide and 10 in Handheld, exercise all 12 apps, switch screens during a PNG save, compare image exports with reference pixels, deliberately block a download and retry it, exercise two-tab study recovery and check that offline copies omit private input.

For the full desktop check, run `npm run audit:desktop`. It writes a separate temporary report directory and verifies one workflow record for each catalog entry, plus the home screen and a resize test in nine window sizes. Use `MK_BROWSERS=chromium,webkit,firefox` to run it in all three engines. The check also compares the visible button labels and summaries observed in each tool with trusted clicks. It treats a study set’s progress as changing text and checks opening the current set separately from switching sets. Randomized answers are checked by position. These counts describe the states the tests visited. Input devices, speech, clipboard and print dialogs use isolated fixtures. Exports use the browsers’ actual file downloads. Test the large optional pack separately with `npm run audit:vision -- /path/to/MunchKit-Vision-Max.pack`. Set `AUDIT_ALL_LEVELS=1` to exercise every model or `AUDIT_CPU=1` for the CPU path. On a WebGPU desktop, `AUDIT_RECOVERY=1` also checks a one-byte change to a test copy and recovery from a simulated graphics failure.

To reproduce optional model packs deliberately, see [Vision](scripts/build-vision.mjs) and [Voice](scripts/build-transcript.mjs). Both support an explicit `--fetch` for pinned public assets. The [narration build](scripts/build-narration.mjs) uses the Flite speech engine and CMU US SLT voice with their licenses included. The regular build does not fetch models. OCR, vision and speech packs include their own notices.

### Optional hosted phone sign-in

Run `MK_BROWSERS=chromium,webkit,firefox npm run audit:phone` to exercise a temporary configured build against a simulated provider, including wrong codes, sign-out and saving the app while signed in. The check intercepts network requests, sends no texts and leaves the public build unchanged.

1. Use a dedicated, approved project with [Supabase phone authentication](https://supabase.com/docs/guides/auth/phone-login), SMS delivery and six-digit codes. Require verification and disable automatic phone confirmation. Set provider-side rate limits, abuse controls and spending limits before public use. The browser cooldown alone cannot prevent SMS abuse. The current UI has no third-party CAPTCHA widget. Keep the feature disabled if the project requires one.
2. Set `MUNCHKIT_SUPABASE_REF` to the 20-character project reference and `MUNCHKIT_SUPABASE_PUBLISHABLE_KEY` to the [publishable key](https://supabase.com/docs/guides/getting-started/api-keys) beginning with `sb_publishable_` in the build environment. Both are public in the resulting HTML. Keep SMS credentials and server keys with the provider.
3. Run `npm run build` and `npm test` for GitHub Pages. For the portfolio mirror, run `node build.js --portfolio` and `npm test` in a second build directory with the same public settings. To enable sign-in on both sites, publish each tested build to its matching address. The optional build allows connections only to the project's HTTPS `/auth/v1/` path. It shows the control on the top-level `https://begonebot.github.io/MunchKit/` and `https://munchai.com/kit/` paths, including their `index.html` files. Test the second address offline with `MK_PHONE_SITE=portfolio MK_BROWSERS=chromium,webkit,firefox npm run audit:phone`. The tests use simulated responses. Verify delivery and sign-out with an approved provider setup before release. To restore the default build, unset both variables and rebuild.

Browser storage is separate for each site. To move a MunchRecall set, use **Save set** on the original site and **New set → Open file** on the other site. The file carries the cards and graded progress. Finish the current answer before exporting. Run `npm run audit:transfer` in desktop Chrome to check this offline. It also reloads halfway through a review and checks that the original and unrelated sets are intact.

To test both packaged editions, run `npm run audit:transfer -- /path/to/kit/index.html` from the GitHub Pages build. The test checks the sharing addresses, permits the mirror’s notice markers and loads each file at its own simulated address.

## Credits

MunchKit’s original code is MIT licensed. Third-party components retain their licenses, recorded in [credits](docs/credits.txt) or in the relevant pack. The app uses the [LAME](https://lame.sourceforge.io/) MP3 encoder through [@breezystack/lamejs 1.2.7](https://www.npmjs.com/package/@breezystack/lamejs/v/1.2.7), licensed under [LGPL 3.0](licenses/LGPL-3.0.txt) with [GPL 3.0](licenses/GPL-3.0.txt).

- [JavaScript encoder source and build files](docs/lamejs-1.2.7-source.zip) come from the [exact upstream revision](https://github.com/shijinyu/lamejs/tree/1fb0ef5fa177413107e2e107d054a9b994e3f79c). The bundled ES module is unmodified. You can modify, debug and replace this module. After installing MunchKit dependencies, replace `node_modules/@breezystack/lamejs/dist/lamejs.js` with a compatible build, run `npm run build` and open the rebuilt HTML. The source package builds with pnpm and Vite.
- The optional [legacy video decoder](docs/munchkit-legacy-video-v1.zip) uses FFmpeg 9.1 under LGPL-2.1-or-later. The [matching source archive](docs/munchkit-legacy-video-v1-source.zip) includes notices, build steps and instructions to replace the decoder locally.
- The remux worker uses [Mediabunny 1.66.8](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz). Its unmodified source is under MPL 2.0. See [the notice](src/remux/NOTICE.txt).

## Research

[Student access to practice tools](research/student-access.md) records the original proposal and free alternatives. The first implementation focuses on portable practice sets and first-round misses. Student demand remains unmeasured.
