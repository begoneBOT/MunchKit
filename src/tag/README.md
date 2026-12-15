# MunchTag

The editor reads local files without uploading or saving their contents in the browser. It treats author fields as claims. It cannot establish who made an uncredited file. Every format can have a separate XMP record. The original file stays untouched.

1. Identify the container by bytes. Show the file properties and readable embedded tags. Keep source data apart from proposed changes.
2. Read an existing XMP packet as XML and apply only the fields the user edits. Preserve other properties and localized values.
3. For writable formats, build a new file in memory, reopen it, and check the saved fields. Give the result a new name. For malformed, incompatible or unsupported formats, offer a separate metadata file.
4. Test pictures by comparing decoded pixels before and after, including transparent images. Check the output in an independent metadata reader. Test reload, non-Latin text, missing fields, unrelated tags, source preservation and offline use.

Use the [Adobe XMP specifications](https://developer.adobe.com/xmp/docs/xmp-specifications/) and [namespaces](https://developer.adobe.com/xmp/docs/xmp-namespaces/), plus the [WebP container specification](https://developers.google.com/speed/webp/docs/riff_container).
