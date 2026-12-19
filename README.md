# 镜核 · 刀形物品人工复核

[打开互动网站](https://yizhongzhang1227-ops.github.io/jinghe-browser/) · [模型与引用](https://yizhongzhang1227-ops.github.io/jinghe-browser/references.html) · [运行文件校验](SHA256SUMS)

基于 1.3.1 的公开浏览器实现。仅在设备本地处理获准使用的静态图片。演练使用程序绘制的抽象几何和明确标记的预设数据，未引入真实视频流、真实监控、评审图像或身份资料。控制台操作与识别结果都须人工确认。

## 准备和运行

从公开仓库下载 main 分支，在本目录执行 `python3 -m http.server 8080 --bind 127.0.0.1`，再从同一台电脑打开 `http://127.0.0.1:8080/`。文件齐备可断网运行。建议使用桌面 Chrome 或 Edge，8 GB 内存。浏览器需支持 WebAssembly SIMD、Web Worker、OffscreenCanvas 和 Web Crypto。第一次分析从同一站点读取权重，校验 SHA-256 后在本机推理。网络和硬件会影响耗时。无需账号、API 密钥、数据库或外部推理服务。

界面与运行规则采用原生 HTML、CSS、JavaScript。在 engine.js 中使用 ONNX Runtime Web 1.22.0 每个 Worker 使用单线程 WASM。在支持的多核设备上，原图与镜像并行执行；低资源设备或辅助线程未就绪时按顺序执行。权重与运行时分别保留上游许可，见 models/ 与 runtime/。YOLOX-S 解码复用潮尺 MIT 代码。浏览器端仅保留当次会话，导出不含原始图像或文件名。

## 区域定位 · YOLOX-S [1, 2]

OpenCV Zoo · object_detection_yolox_2022nov.onnx · 48b10fa505aeb51fbd127fc60a5c660040e823b7 · Apache-2.0。在原图与镜像上查找刀形候选，使用 COCO 连续类别编号 43，合并重叠框。

## 局部对照 · TinyCLIP-ViT-8M-16-Text-3M-YFCC15M [3, 4]

wkcn · a2a8c6eaa2549ad66eb7c31b85022bf58273a26c · MIT。网页沿用本题从原模型导出的 FP32 视觉编码器和固定文本向量 jinghe-tinyclip-7.onnx。对比刀形、雨伞、自拍杆或支架、长面包、折扇、剪刀或餐具、长杆七组固定文本。

## 运行与使用边界

定位分为目标分与类别分的乘积，不代表法律属性。相似度差为刀形与最接近对照组的余弦差。原图裁剪只放大已有像素。反光、遮挡、远景和长条物都可能导致误报或漏报。

## 与桌面版的区别

网页版未启用桌面版 DINOv2 图块复核及两个局部分类器，不沿用桌面版的精度和处理耗时结论。

## 数据与演练

界面中的几何示意由程序直接绘制，数值为规则演练输入，不作为识别证据。选择获许可的静态图片后，ONNX Runtime Web 1.22.0 通过 WebAssembly 在本机执行。开发阶段的图像生成工具只用于离线测试，底层权重版本未披露。公网版不含测试图、实拍图或评审视频。

## 人工复核

禁止使用真实监控或未经授权的材料。不做人脸识别、身份判断或自动处置。导出仅包含结构化记录，使用后请妥善保管。

## 引用

1. [Ge 等，YOLOX: Exceeding YOLO Series in 2021](https://arxiv.org/abs/2107.08430)
2. [OpenCV Zoo · YOLOX-S 模型、许可及修订](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/object_detection_yolox)
3. [Wu 等，TinyCLIP: CLIP Distillation via Affinity Mimicking and Weight Inheritance](https://arxiv.org/abs/2309.12314)
4. [wkcn · TinyCLIP 模型卡和权重修订](https://huggingface.co/wkcn/TinyCLIP-ViT-8M-16-Text-3M-YFCC15M/tree/a2a8c6eaa2549ad66eb7c31b85022bf58273a26c)

## 浏览器端回归

在同一台电脑的 Chrome 上用 9 张已获准的合成测试图片，逐一核对两种执行方式输出的框坐标、得分和筛除原因，结果完全一致。顺序模式平均 1051 ms，最慢 1196 ms；并行模式平均 615 ms，最慢 679 ms。计时范围为模型就绪后的检测和复核阶段，不包含首次加载、网络下载、解码及界面绘制。该小样本结果不能代表其他设备和完整测试集。运行时如实显示单张用时。
