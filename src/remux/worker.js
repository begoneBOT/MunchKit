import { inspectFile, remux } from "./core.js";
self.onmessage = async ({ data }) => {
  try {
    const { file, destination, tags } = data;
    if (!destination) {
      postMessage({ info: await inspectFile(file) });
      return;
    }
    const result = await remux(file, { destination, tags }, (progress) =>
      postMessage({ progress }),
    );
    postMessage({ result }, [result.buffer]);
  } catch (error) {
    postMessage({
      error:
        error.message?.slice(0, 300) || "Could not process this container.",
    });
  }
};
