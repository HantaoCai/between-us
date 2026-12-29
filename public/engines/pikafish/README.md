# 皮卡鱼引擎

象棋人机和 AI 支招使用的单线程 WebAssembly 引擎。

- 引擎文件来自 npm 包 `xiaokuihua-engine-xiangqi@1.0.1`，是 Pikafish-2026-09-06 的修改版 KuihuaFish，按 GPL-3.0 发布，许可见 `COPYING.md`，源码出处与补丁见 `SOURCE.md`。
- `chess-net.data` 是皮卡鱼开发组训练、按 CC0 发布的神经网络，见 `NNUE-LICENSE.md`。
- `worker.js` 在独立线程中通过 UCI 文本指令调用引擎。
- 本站对两个 `.wasm` 做了等长字节替换：内嵌字符串中的 `xiangqi` 改为 `chinese`（默认网络名因此为 `chinese-c07e94a5c7cb.nnue`，`worker.js` 按此名写入），其余与上游构建一致。上游包名、发布标签、网络原始文件名仍以本文上方及 SOURCE.md、NNUE-LICENSE.md 中的原文为准。
