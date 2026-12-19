"use strict";
self.mirrorOnly = true;
importScripts("./engine.js");
self.onmessage = async ({ data }) => {
  try {
    if (data.bytes) {
      const api = await ort.InferenceSession.create(data.bytes, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      });
      cache.set("object_detection_yolox_2022nov.onnx", api);
      postMessage({ ready: true });
    } else postMessage({ rows: await boxes(data.img, 43, 0.005, full, true) });
  } catch {
    postMessage({ error: true });
  } finally {
    data.img?.close();
  }
};
