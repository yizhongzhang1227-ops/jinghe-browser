/* A single worker per open session. No image data are ever sent to any server.
 * Letterbox, grid decode and non-max suppression ported from Chaochi (MIT).
 * See models/Chaochi-MIT.txt and references.html.
 */
"use strict";
importScripts("./runtime/ort.wasm.min.js");
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL("./runtime/", self.location.href).href;
ort.env.logLevel = "error";
const cache = new Map();
const notice = (text) => postMessage({ progress: text });
const clamp = (x) => Math.max(0, Math.min(1, x));
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
async function session(name, sha) {
  if (cache.has(name)) return cache.get(name);
  const res = await fetch("./models/" + name, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!res.ok) throw new Error("无法读取模型，请检查网络并重试。");
  const bytes = await res.arrayBuffer();
  const dig = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if ([...dig].map((x) => x.toString(16).padStart(2, "0")).join("") !== sha)
    throw new Error("模型完整性检查未通过，请刷新重试。");
  if (
    typeof startSecondView === "function" &&
    !self.mirrorOnly &&
    name.includes("yolox")
  )
    startSecondView(bytes.slice(0));
  const api = await ort.InferenceSession.create(bytes, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  cache.set(name, api);
  return api;
}
const gridNet = () =>
  session(
    "object_detection_yolox_2022nov.onnx",
    "c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063",
  );
function overlap(a, b, contain = false) {
  const i =
    Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
    Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  return (
    i / (contain ? Math.min(area(a), area(b)) : area(a) + area(b) - i || 1)
  );
}
function suppress(rows, limit = 0.52, cap = 350, contain = false) {
  const keep = [];
  for (const r of rows.sort((a, b) => b[4] - a[4])) {
    if (
      !keep.some(
        (b) => overlap(b, r) > limit || (contain && overlap(b, r, true) > 0.82),
      )
    )
      keep.push(r);
    if (keep.length >= cap) break;
  }
  return keep;
}
const full = [0, 0, 1, 1];
function pixels(img, rect = full, w = 224, h = w, size = null, flip = false) {
  const [x, y, r, b] = rect,
    pad = size || w;
  const canvas = new OffscreenCanvas(pad, size || h);
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.fillStyle = size ? "#727272" : "#f4f4f0";
  g.fillRect(0, 0, canvas.width, canvas.height);
  if (flip) {
    g.translate(w, 0);
    g.scale(-1, 1);
  }
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(
    img,
    x * img.width,
    y * img.height,
    (r - x) * img.width,
    (b - y) * img.height,
    0,
    0,
    w,
    h,
  );
  return g.getImageData(0, 0, canvas.width, canvas.height).data;
}
function rgb(data, n, normalize = false) {
  const t = n * n,
    x = new Float32Array(3 * t);
  const m = [0.48145466, 0.4578275, 0.40821073],
    s = [0.26862954, 0.26130258, 0.27577711];
  for (let k = 0; k < 3; k++)
    for (let i = 0; i < t; i++)
      x[k * t + i] = normalize
        ? (data[i * 4 + k] / 255 - m[k]) / s[k]
        : data[i * 4 + k];
  return new ort.Tensor("float32", x, [1, 3, n, n]);
}
async function boxes(img, category, min, rect = full, flip = false) {
  const net = await gridNet(),
    rw = rect[2] - rect[0],
    rh = rect[3] - rect[1],
    w = rw * img.width,
    h = rh * img.height,
    scale = 640 / Math.max(w, h);
  const a = Math.max(1, Math.round(w * scale)),
    b = Math.max(1, Math.round(h * scale));
  const x = rgb(pixels(img, rect, a, b, 640, flip), 640);
  const out = await net.run({ [net.inputNames[0]]: x });
  const pred = out[net.outputNames[0]].data;
  if (pred.length !== 8400 * 85) throw new Error("模型输出维度异常。");
  const rows = [];
  let k = 0;
  for (const stride of [8, 16, 32]) {
    for (let i = 0; i < 640 / stride; i++)
      for (let j = 0; j < 640 / stride; j++, k += 85) {
        const score = pred[k + 4] * pred[k + 5 + category];
        if (!Number.isFinite(score) || score < min) continue;
        let cx = ((pred[k] + j) * stride) / a,
          cy = ((pred[k + 1] + i) * stride) / b;
        if (cx < 0 || cx > 1 || cy < 0 || cy > 1) continue;
        if (flip) cx = 1 - cx;
        const dx = (Math.exp(Math.min(8, pred[k + 2])) * 0.5 * stride) / a;
        const dy = (Math.exp(Math.min(8, pred[k + 3])) * 0.5 * stride) / b;
        const r = [
          rect[0] + rw * clamp(cx - dx),
          rect[1] + rh * clamp(cy - dy),
          rect[0] + rw * clamp(cx + dx),
          rect[1] + rh * clamp(cy + dy),
          score,
        ];
        if (Math.min(r[2] - r[0], r[3] - r[1]) > 0.004) rows.push(r);
      }
  }
  return suppress(
    rows,
    category === 43 ? 0.3 : 0.52,
    category === 43 ? 12 : 350,
  );
}
self.onmessage = async ({ data: { img, opts } }) => {
  try {
    if (cache.size === 0) notice("首次加载并校验本地模型，图片留在浏览器内…");
    await prepare();
    notice("正在本机分析…");
    const start = performance.now(),
      res = await analyze(img, opts);
    postMessage({
      res: {
        ...res,
        ms: Math.round(performance.now() - start),
        width: img.width,
        height: img.height,
      },
    });
  } catch (err) {
    console.error(err);
    postMessage({ error: err.message.slice(0, 110) });
  } finally {
    img.close();
  }
};
const prepare = async () => {
  await Promise.all([gridNet(), clipNet()]);
  if (typeof helper !== "undefined" && helper && finish) {
    let timeout;
    try {
      await Promise.race([
        ready,
        new Promise((resolve) => {
          timeout = setTimeout(() => {
            abandon();
            resolve();
          }, 6000);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }
};
async function clip(img, rect) {
  const api = await clipNet();
  const x = rgb(pixels(img, rect), 224, true);
  const output = await api.run({ [api.inputNames[0]]: x });
  const scores = [...output[api.outputNames[0]].data];
  if (!scores.every(Number.isFinite)) throw new Error("比对结果无效。");
  return scores;
}
// Run the two independent orientations in parallel on capable devices.
// The helper receives a copy of the already-verified weights, never the file name.
let helper = null,
  ready = null,
  finish = null,
  reply = null;
function abandon() {
  helper?.terminate();
  helper = null;
  finish?.(false);
  finish = null;
  reply?.(null);
  reply = null;
}
function startSecondView(bytes) {
  if (
    typeof Worker === "undefined" ||
    (navigator.hardwareConcurrency || 1) < 4 ||
    (navigator.deviceMemory || 8) < 4
  )
    return;
  try {
    helper = new Worker("./mirror.js");
    ready = new Promise((ok) => {
      finish = ok;
    });
    helper.onmessage = ({ data }) => {
      if (data.ready) {
        finish?.(true);
        finish = null;
      } else if (data.rows) {
        reply?.(data.rows);
        reply = null;
      } else abandon();
    };
    helper.onerror = (e) => {
      e.preventDefault();
      abandon();
    };
    helper.postMessage({ bytes }, [bytes]);
  } catch {
    abandon();
  }
}
async function parallelView(img) {
  if (!helper || !(await ready)) return null;
  const copy = await createImageBitmap(img);
  return new Promise((resolve) => {
    const timer = setTimeout(() => abandon(), 6000);
    reply = (v) => {
      clearTimeout(timer);
      resolve(v);
    };
    try {
      helper.postMessage({ img: copy }, [copy]);
    } catch {
      copy.close();
      abandon();
    }
  });
}
const clipNet = () =>
  session(
    "jinghe-tinyclip-7.onnx",
    "b71cc436cfdcaa18c966032a468f0bacc5d3193b69cd48d4e2b8d2f67d8422d3",
  );
const labels = [
  "刀形外观",
  "雨伞",
  "自拍杆或支架",
  "长面包",
  "折扇",
  "剪刀或餐具",
  "长杆类",
];
function neutral(img, box) {
  const pix = pixels(img, box, 96);
  let n = 0,
    a = 0,
    c = 0;
  for (let i = 0; i < 96 * 96; i++) {
    const r = pix[i * 4],
      g = pix[i * 4 + 1],
      b = pix[i * 4 + 2],
      x = i % 96,
      y = (i / 96) | 0;
    const range = Math.max(r, g, b) - Math.min(r, g, b),
      pale = range < 30 && r + g + b > 369;
    if (pale) n++;
    if (x >= 26 && x < 70 && y >= 34 && y < 62) {
      if (pale) a++;
      if (range > 60) c++;
    }
  }
  return [n / 9216, a / 1232, c / 1232];
}
async function analyze(img) {
  const otherPending = parallelView(img).catch(() => null);
  const one = await boxes(img, 43, 0.005);
  const other =
    (await otherPending) || (await boxes(img, 43, 0.005, full, true));
  const list = [];
  for (const [src, ref] of [
    [one, other],
    [other, one],
  ])
    for (const row of src)
      if (row[4] >= 0.08) {
        list.push([
          ...row,
          Math.max(
            0,
            ...ref.filter((b) => overlap(row, b) > 0.4).map((b) => b[4]),
          ),
        ]);
      }
  const items = [];
  for (const row of suppress(list, 0.3, 6)) {
    const [l, t, r, b, score, agree] = row;
    const pad = Math.max(r - l, b - t) * 0.12;
    const prob = await clip(
      img,
      [l - pad, t - pad, r + pad, b + pad].map(clamp),
    );
    const alt = prob.indexOf(Math.max(...prob.slice(1)), 1);
    const gap = prob[0] - prob[alt];
    const [grey, mid, color] = neutral(img, row);
    const w = (r - l) * img.width,
      h = (b - t) * img.height,
      aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
    const consistent =
      mid > 0.2 && color < 0.08 && score > 0.35 && agree > 0.16;
    let reason = "";
    if (score < 0.16 && (area(row) < 0.02 || (gap < -0.005 && aspect < 3.5)))
      reason = "低分与外观证据不足";
    else if (gap < (consistent ? -0.035 : -0.02)) reason = "相似物特征更强";
    else if (score < 0.6 && grey < 0.08 && gap < 0.01)
      reason = "弱候选的亮区不足";
    else if (score < 0.6 && gap < 0 && [1, 2, 4, 6].includes(alt) && mid < 0.2)
      reason = "倾向其他长条物";
    else if (agree < 0.03 && score < 0.55 && gap < 0.01)
      reason = "两次定位不一致";
    else if (score < 0.3 && (mid < 0.4 || mid < 0.65 * grey || color > 0.15))
      reason = "中心亮区不足";
    items.push({
      rect: row.slice(0, 4),
      score,
      agree,
      gap,
      alt: labels[alt],
      reason,
    });
  }
  return { items };
}
