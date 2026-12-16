// One embedded container library, with a fresh dedicated worker for each job.
// A job gets only the file bytes and options for the action the user selected.
import { runSlides } from "./video/slides-worker.js";
import { runLegacy } from "./legacyvideo/worker.js";
import { runRingtone } from "./sound/ringtone-worker.js";
import { runRemux } from "./remux/worker.js";

self.onmessage = ({ data }) => {
  switch (data.operation) {
    case "slides":
      return runSlides(data);
    case "legacy":
      return runLegacy(data);
    case "ringtone":
      return runRingtone(data.channels);
    case "remux":
      return runRemux(data);
    default:
      postMessage({ error: "Unknown media operation." });
  }
};
