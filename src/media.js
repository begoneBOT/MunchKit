import { suggest } from "./route.js";
import { formats } from "./video/media.js";

const audio = "Audio converter",
  extract = "Extract video audio";
const image = "Image converter",
  pictures = "Batch image converter";
const legacy = "AVI and WMV to MP4",
  remux = "Remux video",
  video = "Convert video";
const filter =
  "image/*,audio/*,video/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.avif,.gif,.tiff,.tif,.svg,.bmp,.ico,.mp4,.webm,.avi,.mov,.m4v,.mkv,.wmv,.asf,.wav,.mp3,.flac,.m4a,.ogg,.aac,.m4r";

// A conversion never starts until a person confirms the destination tool's controls.
// Use the same header and size checks as the home file picker.
export function destinations(names, recordable = formats(), webp = true) {
  const has = (title) => names.includes(title);
  const items = [];
  function add(label, title, description, values = {}) {
    if (has(title)) items.push({ label, title, description, values });
  }
  add(
    "MP4 · legacy decoder",
    legacy,
    "For older clips. Choose the optional decoder ZIP in the next step. Video and audio encoders depend on the browser.",
  );
  if (has(remux)) {
    for (const container of ["MP4", "MOV", "MKV", "WebM"]) {
      add(
        container + " · copy tracks",
        remux,
        "Keep the original quality. The next step checks the selected container against the actual tracks.",
        { "New container": container },
      );
    }
  }
  if (has(video) || has("GIF to video"))
    for (const mime of recordable) {
      const tag = mime === "video/mp4" ? "MP4" : "WebM";
      add(
        tag + " · re-encode",
        video,
        "Change the size or bitrate while recording the playable clip in real time.",
        { Output: tag.toUpperCase() },
      );
      add(
        tag + " · animation",
        "GIF to video",
        "Turn one loop of an animated GIF into a video.",
        { "Video format": mime },
      );
    }
  add(
    "GIF · short clip",
    "Video to GIF",
    "Pick a start time and duration for the animation.",
  );
  for (const title of [audio, extract])
    for (const type of ["MP3", "WAV"]) {
      const format =
        type === "WAV"
          ? "Uncompressed PCM sound."
          : "Smaller file with adjustable bitrate.";
      add(
        type + (title === extract ? " · soundtrack" : ""),
        title,
        format + " Up to three minutes with a supported audio track.",
        { Output: type },
      );
    }
  add(
    "Ringtone",
    "Ringtone maker",
    "Select a short section and fade its edges. WAV, MP3 or M4R where supported.",
  );
  add(
    "PNG · all frames",
    "GIF frames",
    "Save each animation frame as a separate PNG inside one ZIP.",
  );
  const single = has(image);
  for (const type of ["JPEG", "PNG", ...(webp ? ["WebP"] : [])]) {
    add(
      type + (single ? "" : " · ZIP"),
      single ? image : pictures,
      (type === "JPEG"
        ? "Flattens transparency on white."
        : "Keeps transparent pixels.") +
        (single ? "" : " Exports a still image inside a ZIP."),
      { [single ? "Export as" : "Convert to"]: type },
    );
  }
  add(
    "PDF · photo page",
    pictures,
    "Create a document with one white-backed JPEG page.",
    { "Convert to": "PDF" },
  );
  return items;
}
export function canEncodeWebP() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    return canvas.toDataURL("image/webp").startsWith("data:image/webp;");
  } catch {
    return false;
  }
}

export function registerMedia(kit, launch) {
  const {
    tool,
    field,
    files,
    selected,
    node,
    button,
    status,
    active,
    onClose,
  } = kit;
  tool(
    "Media converter",
    "Files",
    "file-output",
    "Choose a photo, recording or video, then pick the output.",
    () => {
      const alive = active(),
        picker = files(filter);
      const prompt = node(
        "p",
        "Select one file to see matching formats. You can review the settings before saving a copy.",
      );
      const options = node("div");
      const label = node("p", "", "file-hint", options);
      const output = field("Destination", [], undefined, options);
      const description = node("p", "", "", options);
      description.setAttribute("aria-live", "polite");
      let choices = [],
        revision = 0,
        source;
      const next = button(
        "Review settings",
        () => {
          const choice = choices[output.selectedIndex];
          if (!choice || !source || picker.files[0] !== source)
            throw Error("Choose a file and destination.");
          launch(choice, source);
        },
        options,
      );
      const update = () => {
        const choice = choices[output.selectedIndex];
        description.textContent = choice?.description || "";
        next.disabled = !choice;
        next.textContent = choice
          ? "Continue to " + choice.title
          : "Review settings";
      };
      output.onchange = update;
      options.hidden = true;
      picker.onchange = async () => {
        const id = ++revision;
        options.hidden = true;
        prompt.hidden = false;
        source = undefined;
        choices = [];
        output.replaceChildren();
        status();
        if (!picker.files.length) return;
        try {
          const [file] = selected(picker);
          status("Reading file header…");
          const { names, label: type, bytes } = await suggest([file]);
          if (!alive() || id !== revision) return;
          choices = destinations(names, formats(), canEncodeWebP());
          if (!choices.length)
            throw Error(
              "No conversion matches this file's header, extension and size. Try a smaller supported photo, audio or video file.",
            );
          source = file;
          label.textContent = type + " · " + bytes.toLocaleString() + " bytes";
          for (const item of choices)
            output.add(new Option(item.label, item.label));
          update();
          prompt.hidden = true;
          options.hidden = false;
          status();
        } catch (error) {
          if (alive() && id === revision) status(error.message, true);
        }
      };
      onClose(() => {
        revision++;
        source = undefined;
        choices = [];
      });
    },
    "convert media file converter change format audio video photo destination",
  );
}
