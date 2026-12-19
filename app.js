"use strict";
const $ = (id) => document.getElementById(id),
  project = document.body.dataset.project;
const screenEl = $("screen"),
  g = screenEl.getContext("2d"),
  W = 1320,
  H = 730;
const graph = document.createElement("canvas");
graph.width = W;
graph.height = H;
const base = graph.getContext("2d");
const pct = (x) => (Number.isFinite(x) ? Math.round(x * 100) + "%" : "—"),
  fix = (x) => (Number.isFinite(x) ? x.toFixed(1) : "—");
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)),
  pad = (n) => String(n).padStart(2, "0");
const logical = (p) => [view.x + p[0] * view.w, view.y + p[1] * view.h];
let view = { x: 0, y: 0, w: W, h: H },
  seq = [],
  cursor = 0,
  selected = 0,
  local = false,
  playing = null,
  worker = null,
  pending = null,
  busy = false,
  epoch = 0,
  flags = [],
  reviews = {},
  reviewKey = "",
  warming = true,
  showBoxes = true;
const maxFiles = { "01": 90, "06": 12, "08": 24 }[project];
function warn(t = "") {
  $("alert").hidden = !t;
  $("alert").textContent = t;
}
function setPressed(id, val) {
  $(id)?.setAttribute("aria-pressed", String(val));
}
function stat(labels) {
  $("stats").innerHTML = labels
    .map(
      ([title, value, color]) =>
        '<div class="stat"><small>' +
        title +
        "</small><strong" +
        (color ? ' style="color:' + color + '"' : "") +
        ">" +
        value +
        "</strong></div>",
    )
    .join("");
}
function data(label, value) {
  return (
    '<div class="data"><span>' +
    label +
    "</span><strong>" +
    value +
    "</strong></div>"
  );
}
function grid(ctx, ink = "#163438", line = "#ffffff0b") {
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (let x = 0; x < W; x += 55) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = 0; y < H; y += 55) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();
}
function label(
  ctx,
  text,
  x,
  y,
  color = "#f3faf6",
  bg = "#163339df",
  size = 22,
) {
  ctx.save();
  ctx.font = "550 " + size + "px system-ui";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 26,
    h = size + 16;
  x = clamp(x, 6, W - w - 6);
  y = clamp(y, 6, H - h - 6);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, x + 13, y + h / 2);
  ctx.restore();
}
function box(rect, caption, color = "#ffd28d", strong = false) {
  const [x, y] = logical(rect),
    w = (rect[2] - rect[0]) * view.w,
    h = (rect[3] - rect[1]) * view.h;
  g.save();
  g.strokeStyle = color;
  g.lineWidth = strong ? 5 : 2.4;
  g.strokeRect(x, y, w, h);
  if (caption)
    label(g, caption, x, y > 48 ? y - 43 : y + 5, "#112c38", color, 21);
  g.restore();
}
function imageBackground() {
  const img = seq[cursor]?.thumb;
  view = { x: 0, y: 0, w: W, h: H };
  if (!img) {
    grid(base);
    return false;
  }
  base.fillStyle = "#132232";
  base.fillRect(0, 0, W, H);
  const scale = Math.min(W / img.width, H / img.height),
    w = scale * img.width,
    h = scale * img.height;
  view = { x: (W - w) / 2, y: (H - h) / 2, w, h };
  base.drawImage(img, view.x, view.y, w, h);
  return true;
}
function point(e) {
  const b = screenEl.getBoundingClientRect();
  return [
    clamp((((e.clientX - b.left) * W) / b.width - view.x) / view.w),
    clamp((((e.clientY - b.top) * H) / b.height - view.y) / view.h),
  ];
}
function halt() {
  clearInterval(playing);
  playing = null;
  $("play").textContent =
    project === "06" && !local
      ? "切换示意"
      : project === "08"
        ? "更换演练"
        : "播放序列";
}
function change(i) {
  if (!seq.length) return;
  cursor = clamp(i, 0, seq.length - 1);
  selected = 0;
  draw();
}
function togglePlay() {
  if (playing) {
    halt();
    return;
  }
  if (seq.length < 2) return;
  if (cursor >= seq.length - 1) change(0);
  $("play").textContent = "暂停";
  playing = setInterval(
    () => {
      change(cursor + 1);
      if (cursor >= seq.length - 1) halt();
    },
    project === "01" ? 300 : 1000,
  );
}
function listing(entries, empty, key) {
  flags = entries;
  reviewKey = key || "frame-" + cursor;
  $("rows").innerHTML = entries.length
    ? entries
        .map(
          (a, i) =>
            '<button class="row ' +
            (a.key === key ? "sel" : "") +
            '" data-entry="' +
            i +
            '"><small>' +
            a.when +
            "</small><span>" +
            a.title +
            '</span><span class="badge">' +
            (reviews[a.key]?.decision || a.detail || "待复核") +
            "</span></button>",
        )
        .join("")
    : '<p class="empty">' + empty + "</p>";
  $("verdict").value = reviews[reviewKey]?.decision || "待复核";
  $("saved").textContent = reviews[reviewKey] ? "已记录本次意见" : "";
  $("save").disabled = !seq.length || seq[cursor].waiting === true;
  $("export").disabled = $("save").disabled;
}
function stamp() {
  const item = seq[cursor];
  $("source").textContent = local ? "本机图片" : "图形演练";
  $("source").classList.toggle("local", local);
  $("meta").textContent = item?.waiting
    ? "未分析"
    : local
      ? item.width + " × " + item.height + " · 推理 " + item.ms + " ms"
      : "预设数据 · 非模型输出";
  $("slider").max = Math.max(0, seq.length - 1);
  $("slider").value = cursor;
  $("pos").textContent = seq.length
    ? pad(cursor + 1) + " / " + pad(seq.length)
    : "—";
  $("back").disabled = cursor === 0;
  $("next").disabled = cursor >= seq.length - 1;
  $("slider").disabled = seq.length < 2;
  $("play").disabled = seq.length < 2 && project !== "06";
  $("pick").disabled = busy;
}
function draw() {
  if (!seq.length) return;
  if (!playing)
    $("play").textContent =
      project === "06" && !local
        ? "切换示意"
        : project === "08"
          ? "更换演练"
          : "播放序列";
  stamp();
  imageBackground();
  paint();
}
function release(array) {
  for (const a of array) {
    a.thumb?.close?.();
  }
}
function replaceSeries(next, isLocal = false, start = 0) {
  halt();
  release(seq);
  seq = next;
  local = isLocal;
  cursor = start;
  selected = 0;
  reviews = {};
  flags = [];
  warn();
  rebuild();
  draw();
}
function stopWorker() {
  epoch++;
  worker?.terminate();
  worker = null;
  warming = true;
  if (pending) pending.reject(new Error("已停止分析，本组未写入。"));
  pending = null;
  loading(false);
}
function loading(value) {
  busy = value;
  $("loader").hidden = !busy;
  for (const id of [
    "pick",
    "sample",
    "tiles",
    "apply",
    "activate",
    "area",
    "step",
    "yellow",
    "orange",
    "red",
    "threshold",
    "duration",
    "camera",
    "replay",
    "play",
    "clear",
  ])
    if ($(id)) $(id).disabled = busy;
  if (!busy && seq.length) {
    stamp();
    if (typeof gate === "function") gate();
  }
}
function infer(img, opts, stamp) {
  if (!worker) {
    worker = new Worker("./engine.js");
    worker.onmessage = ({ data }) => {
      if (data.progress) {
        $("info").textContent = stampText + "　" + data.progress;
        return;
      }
      const p = pending;
      pending = null;
      if (data.error) p?.reject(new Error(data.error));
      else {
        warming = false;
        p?.resolve(data.res);
      }
    };
    worker.onerror = () => {
      pending?.reject(new Error("识别组件未启动，请使用新版 Chrome 或 Edge。"));
      pending = null;
      worker?.terminate();
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    worker.postMessage({ img, opts }, [img]);
  });
}
let stampText = "";
function checkFiles(files) {
  if (!files.length || files.length > maxFiles)
    throw Error("一次请选择 1 至 " + maxFiles + " 张静态图片。");
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > 320 * 1024 * 1024) throw Error("本组超过 320 MB，请拆成多组。");
  for (const f of files)
    if (
      !/^image\/(png|jpeg|webp)$/.test(f.type) ||
      !f.size ||
      f.size > 12 * 1024 * 1024
    )
      throw Error(
        "请选择完整的 JPEG、PNG 或 WebP 静态图片，单张不超过 12 MB。",
      );
}
async function validateStatic(file) {
  const buf = new Uint8Array(await file.slice(0, 131072).arrayBuffer());
  const head = String.fromCharCode(...buf.slice(0, 16));
  const animated =
    (file.type === "image/png" &&
      new TextDecoder("latin1").decode(buf).includes("acTL")) ||
    (head.startsWith("RIFF") && head.endsWith("VP8X") && Boolean(buf[20] & 2));
  if (animated) throw Error("不接受动画，请改用静态图片序列。");
}
async function preview(img) {
  const resize = Math.min(
    1,
    (project === "06" ? 2600 : 1280) / Math.max(img.width, img.height),
  );
  return await createImageBitmap(img, {
    resizeWidth: Math.max(1, Math.round(img.width * resize)),
    resizeHeight: Math.max(1, Math.round(img.height * resize)),
    resizeQuality: "high",
  });
}
async function hashStill(thumb, file) {
  const pix = document.createElement("canvas");
  pix.width = 40;
  pix.height = 30;
  const ctx = pix.getContext("2d");
  ctx.drawImage(thumb, 0, 0, 40, 30);
  const raw = ctx.getImageData(0, 0, 40, 30).data;
  const luma = [];
  for (let i = 0; i < raw.length; i += 4)
    luma.push(
      Math.round(0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2]),
    );
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
  );
  return {
    preview: luma,
    fingerprint: [...bytes]
      .map((x) => x.toString(16).padStart(2, "0"))
      .join(""),
  };
}
async function processFiles(list) {
  if (busy) return;
  warn();
  halt();
  const files = Array.from(list).sort((a, b) =>
    a.name.localeCompare(b.name, "zh", { numeric: true }),
  );
  const id = ++epoch,
    output = [];
  try {
    checkFiles(files);
    if (typeof validate === "function") validate();
    if (typeof allowed === "function" && !allowed())
      throw new Error("请先手动开启值班时段。");
    if (!window.isSecureContext || !window.OffscreenCanvas)
      throw Error("请使用 HTTPS 和支持离屏画布的新版浏览器。");
    loading(true);
    $("meter").removeAttribute("value");
    for (const [i, file] of files.entries()) {
      stampText = "第 " + (i + 1) + " / " + files.length + " 张";
      $("info").textContent = stampText + "　读取图片…";
      await validateStatic(file);
      let img = await createImageBitmap(file);
      if (
        Math.min(img.width, img.height) < 64 ||
        img.width * img.height > 24000000
      ) {
        img.close();
        throw Error("图片短边至少 64 像素，最多 2400 万像素。");
      }
      const thumb = await preview(img);
      const extra = project === "08" ? await hashStill(thumb, file) : {};
      if (epoch !== id) {
        thumb.close();
        img.close();
        return;
      }
      const res = await infer(img, { tiles: !!$("tiles")?.checked }, stampText);
      if (epoch !== id) {
        thumb.close();
        return;
      }
      output.push({ ...res, thumb, ...extra });
      $("meter").max = files.length;
      $("meter").value = i + 1;
      if (typeof allowed === "function" && !allowed())
        throw Error("值班时段已结束，本次结果未写入。");
    }
    if (epoch === id) {
      replaceSeries(output, true, 0);
      if (typeof afterFiles === "function") afterFiles();
    }
  } catch (e) {
    if (seq !== output) release(output);
    if (id === epoch)
      warn(
        "未完成分析。" +
          (e.message || "请核对图片格式与网络。") +
          " 原有记录保持不变。",
      );
  } finally {
    if (id === epoch) loading(false);
  }
}
function exportReport() {
  const out = {
    project,
    version: "web-1",
    input: local ? "local-static-images" : "simulated-observations",
    generated: new Date().toISOString(),
    description: "仅供人工复核。未包含图片、文件名和身份信息。",
    review: reviews,
    ...report(),
  };
  const a = document.createElement("a");
  a.download = "review-" + project + "-" + Date.now() + ".json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 6000);
}
function boot() {
  $("pick").onclick = () => $("files").click();
  $("files").onchange = (e) => {
    let files = [...e.target.files];
    e.target.value = "";
    if (!files.length) return;
    if (typeof chosen === "function") chosen(files);
    else processFiles(files);
  };
  $("sample").onclick = () => {
    if (!busy) demo();
  };
  $("slider").oninput = (e) => {
    halt();
    change(+e.target.value);
  };
  $("back").onclick = () => {
    halt();
    change(cursor - 1);
  };
  $("next").onclick = () => {
    halt();
    change(cursor + 1);
  };
  $("play").onclick = togglePlay;
  $("cancel").onclick = () => {
    stopWorker();
    warn("已停止，未写入本组结果。");
  };
  if ($("boxswitch"))
    $("boxswitch").onclick = () => {
      showBoxes = !showBoxes;
      setPressed("boxswitch", showBoxes);
      draw();
    };
  $("rows").onclick = (e) => {
    const row = e.target.closest("button[data-entry]");
    if (!row) return;
    halt();
    const a = flags[+row.dataset.entry];
    cursor = a.index;
    selected = a.slot ?? 0;
    draw();
  };
  $("save").onclick = () => {
    if ($("save").disabled) return;
    const decision = $("verdict").value;
    reviews[reviewKey] = { decision, at: new Date().toISOString() };
    draw();
    $("saved").textContent = "已记录 · " + decision;
  };
  $("export").onclick = exportReport;
  $("clear").onclick = () => $("confirm").showModal();
  $("confirm").onclose = () => {
    if ($("confirm").returnValue === "ok") {
      stopWorker();
      if (typeof resetDuty === "function") resetDuty();
      demo();
      warn("已清空本机图片和复核记录，当前显示图形演练。");
    }
  };
  init();
  demo();
}

let showAll = false,
  zoom = null;
function demo() {
  showAll = false;
  setPressed("showAll", false);
  zoom = null;
  replaceSeries([
    {
      items: [
        {
          rect: [0.19, 0.36, 0.8, 0.58],
          score: 0.86,
          agree: 0.81,
          alt: "剪刀或餐具",
          gap: 0.046,
          reason: "",
        },
      ],
    },
    {
      items: [
        {
          rect: [0.21, 0.38, 0.78, 0.59],
          score: 0.24,
          agree: 0.1,
          alt: "雨伞",
          gap: -0.078,
          reason: "相似物特征更强",
        },
      ],
    },
    {
      items: [
        {
          rect: [0.09, 0.26, 0.57, 0.43],
          score: 0.73,
          agree: 0.68,
          alt: "剪刀或餐具",
          gap: 0.029,
          reason: "",
        },
        {
          rect: [0.38, 0.57, 0.85, 0.73],
          score: 0.47,
          agree: 0.14,
          alt: "自拍杆或支架",
          gap: -0.053,
          reason: "倾向其他长条物",
        },
      ],
    },
  ]);
}
function rebuild() {
  zoom = null;
}
function silhouette(c, a, type) {
  const x = a.rect[0] * W + 24,
    y = a.rect[1] * H + 12,
    w = (a.rect[2] - a.rect[0]) * W - 48,
    h = (a.rect[3] - a.rect[1]) * H - 24;
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  c.lineCap = "round";
  c.lineJoin = "round";
  c.fillStyle = "#94b5da";
  if (type === "alt") {
    c.beginPath();
    c.roundRect(0.05, 0.3, 0.77, 0.41, 0.12);
    c.fill();
    c.fillStyle = "#5278a4";
    c.fillRect(0.36, 0.26, 0.06, 0.49);
    c.fillStyle = "#a9c3d9";
    c.fillRect(0.81, 0.46, 0.14, 0.1);
    c.fillRect(0.01, 0.46, 0.08, 0.1);
    c.fillStyle = "#cd9968";
    c.fillRect(0.91, 0.32, 0.065, 0.4);
    c.fillRect(0.835, 0.64, 0.12, 0.1);
  } else {
    c.fillStyle = "#93b5d4";
    c.beginPath();
    c.moveTo(0.05, 0.36);
    c.lineTo(0.64, 0.3);
    c.lineTo(0.64, 0.75);
    c.lineTo(0.19, 0.7);
    c.closePath();
    c.fill();
    c.fillStyle = "#ccdeef";
    c.beginPath();
    c.moveTo(0.05, 0.36);
    c.lineTo(0.23, 0.55);
    c.lineTo(0.64, 0.55);
    c.lineTo(0.64, 0.75);
    c.lineTo(0.19, 0.7);
    c.fill();
    c.fillStyle = "#ae835f";
    c.beginPath();
    c.roundRect(0.64, 0.37, 0.33, 0.28, 0.055);
    c.fill();
    c.fillStyle = "#d5b484";
    c.fillRect(0.64, 0.26, 0.034, 0.5);
  }
  c.restore();
}
function detail(pt, width) {
  const cv = $("detail"),
    c = cv.getContext("2d"),
    thumb = seq[cursor].thumb;
  const src = thumb || graph,
    cx = pt[0] * src.width,
    cy = pt[1] * src.height;
  const w = Math.min(
    src.width,
    (src.height * cv.width) / cv.height,
    Math.max(6, src.width * width),
  );
  const h = (w * cv.height) / cv.width;
  const sx = clamp(cx - w / 2, 0, src.width - w),
    sy = clamp(cy - h / 2, 0, src.height - h);
  c.clearRect(0, 0, cv.width, cv.height);
  c.drawImage(src, sx, sy, w, h, 0, 0, cv.width, cv.height);
  $("zoomAt").textContent = fix(src.width / w) + "× 相对全图";
}
function paint() {
  const group = seq[cursor],
    visible = group.items
      .map((v, i) => ({ ...v, slot: i }))
      .filter((v) => showAll || !v.reason);
  const active = visible.find((a) => a.slot === selected) || visible[0];
  selected = active?.slot ?? 0;
  if (!local) {
    grid(base, "#1d2d47", "#3e526e77");
    base.strokeStyle = "#93a7c43b";
    base.setLineDash([7, 13]);
    base.lineWidth = 2;
    base.beginPath();
    base.moveTo(0, H * 0.5);
    base.lineTo(W, H * 0.5);
    base.moveTo(W * 0.5, 0);
    base.lineTo(W * 0.5, H);
    base.stroke();
    base.setLineDash([]);
    label(
      base,
      "示意图　/　" + ["单个候选", "相似物对照", "两处候选"][cursor],
      36,
      30,
      "#d1e1f8",
      "#304a6e",
    );
    for (const v of group.items) silhouette(base, v, v.reason ? "alt" : "hint");
    label(
      base,
      "几何示意 · 仅演示复核步骤",
      34,
      H - 74,
      "#bdccde",
      "#1d2d47",
      22,
    );
  }
  g.drawImage(graph, 0, 0);
  if (showBoxes)
    for (const a of visible)
      box(
        a.rect,
        String.fromCharCode(65 + a.slot) +
          "  " +
          pct(a.score) +
          (a.reason ? " · 已筛除" : ""),
        a.reason ? "#c6d6ea" : "#ffda90",
        a.slot === selected,
      );
  const kept = group.items.filter((x) => !x.reason).length;
  stat([
    ["保留候选", kept],
    ["已筛除", group.items.length - kept],
    ["当前定位分", pct(active?.score)],
    ["本组图片", seq.length],
  ]);
  $("hint").textContent =
    (local
      ? "识别来自浏览器内模型。"
      : "演练示例有单个候选、相似物和两处候选。") +
    (group.items.length > kept && !showAll
      ? " 点击「查看筛除」复查弱候选。"
      : " 点击任意位置检查局部。");
  const a = active,
    rect = a?.rect;
  const pt =
    zoom ||
    (a ? [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2] : [0.5, 0.5]);
  detail(
    pt,
    zoom
      ? 0.18
      : a
        ? Math.min(0.95, Math.max((rect[2] - rect[0]) * 0.55, 0.12))
        : 0.35,
  );
  if (zoom) {
    const [x, y] = logical(zoom);
    g.beginPath();
    g.strokeStyle = "#fff";
    g.lineWidth = 3;
    g.arc(x, y, 24, 0, 2 * Math.PI);
    g.stroke();
  }
  $("evidence").innerHTML = a
    ? data(
        "当前区域",
        String.fromCharCode(65 + selected) +
          " · " +
          (a.reason ? "已筛除" : "待复核"),
      ) + data("定位分 / 镜像对应", pct(a.score) + " / " + pct(a.agree))
    : "请点画面检查任意位置。";
  $("compare").innerHTML = a
    ? "<b>" +
      a.alt +
      "</b> 最接近的对照" +
      data("刀形减对照", (a.gap >= 0 ? "+" : "") + a.gap.toFixed(3)) +
      data("筛查依据", a.reason || "保留供人工复核")
    : "当前没有保留候选，请结合原图检查。";
  const entries = visible.map((v) => ({
    key: cursor + "-" + v.slot,
    index: cursor,
    slot: v.slot,
    when: "位置 " + String.fromCharCode(65 + v.slot),
    title: (v.reason || "刀形候选") + " · " + pct(v.score),
    detail: v.reason ? "已筛除" : "待复核",
  }));
  listing(
    entries,
    group.items.length
      ? "本张的候选均已筛除，仍可点击「查看筛除」。"
      : "当前没有定位到候选，不能据此判定物品不存在。",
    a ? cursor + "-" + selected : "frame-" + cursor,
  );
}
function report() {
  return {
    frames: seq.map(({ items, width, height, ms }) => ({
      items,
      width,
      height,
      ms,
    })),
  };
}
function init() {
  $("showAll").onclick = () => {
    showAll = !showAll;
    setPressed("showAll", showAll);
    zoom = null;
    draw();
  };
  $("play").onclick = () => {
    if (local) togglePlay();
    else change((cursor + 1) % seq.length);
  };
  screenEl.onclick = (e) => {
    zoom = point(e);
    const pos = seq[cursor].items.findIndex(
      ({ rect: r, reason }) =>
        (!reason || showAll) &&
        zoom[0] >= r[0] &&
        zoom[1] >= r[1] &&
        zoom[0] <= r[2] &&
        zoom[1] <= r[3],
    );
    if (pos >= 0) selected = pos;
    draw();
  };
  for (const k of ["slider", "next", "back", "rows", "play"])
    $(k).addEventListener(
      k === "slider" ? "input" : "click",
      () => {
        zoom = null;
      },
      true,
    );
}
function afterFiles() {
  $("play").textContent = "播放序列";
}

boot();
