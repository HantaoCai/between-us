# 皮卡鱼引擎

象棋人机和 AI 支招使用的单线程 WebAssembly 引擎。

- 引擎文件来自 npm 包 `xiaokuihua-engine-xiangqi@1.0.1`，是 Pikafish-2026-09-06 的修改版 KuihuaFish，按 GPL-3.0 发布，许可见 `COPYING.md`，源码出处与补丁见 `SOURCE.md`。
- `xiangqi-net.data` 是皮卡鱼开发组训练、按 CC0 发布的神经网络，见 `NNUE-LICENSE.md`。
- `worker.js` 在独立线程中通过 UCI 文本指令调用引擎。
