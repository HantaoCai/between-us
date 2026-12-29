# 葵花鱼（KuihuaFish）引擎源码说明（GPL-3.0）

**葵花鱼（KuihuaFish）是皮卡鱼（[Pikafish](https://github.com/official-pikafish/Pikafish)）的修改版，用 [Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish) 的中国象棋神经网络做评估。** 搜索沿用皮卡鱼，评估部分按 Fairy-Stockfish 的网络格式重写。网页用的 `kuihuafish.js` / `kuihuafish.wasm`（以及不带 SIMD 的 `kuihuafish-nosimd.js` / `kuihuafish-nosimd.wasm`）是它编译成的单线程 WebAssembly，按 GNU GPL v3 发布（许可证全文：[COPYING.md](COPYING.md)）。按 GPL-3.0 第 5a 条，引擎的 UCI 名称写明了修改：`id name KuihuaFish dev-日期 (modified Pikafish-2026-09-06, Fairy-Stockfish xiangqi NNUE)`，`id author the Pikafish developers (see AUTHORS file), modified 2026-12-10`。

## 对应源码

- 搜索与引擎框架：https://github.com/official-pikafish/Pikafish ，标签 `Pikafish-2026-09-06`，提交 `4c17cee11f888ae1d48a9494f2e2239f019f0a1f`。
- 评估：按 Fairy-Stockfish（https://github.com/fairy-stockfish/Fairy-Stockfish ，提交 `84dd49a4bd00b9959b07e1b917d362c46e6f6d75`，GPL-3.0）的中国象棋 NNUE 格式和算法，在皮卡鱼的 NNUE 代码里重新实现：
  - 输入特征 HalfKAv2（Fairy-Stockfish `src/nnue/features/half_ka_v2_variants.cpp`，下标的计算在 `src/variant.cpp` 的 `Variant::conclude()`）：9 个将位桶 × 13 个棋子平面 × 90 格 = 10530 维；黑方视角只上下翻转；
  - 特征变换（`src/nnue/nnue_feature_transformer.h`）：16 位权重，每方 512 维，输出截断到 0..127；8 个 PSQT 桶；
  - 网络结构（`src/nnue/nnue_architecture.h`）：1024 → 16 → 32 → 1，8 个层栈，按棋子数选桶 `(棋子数 − 1) × 8 / 32`；
  - 网络输出（`src/nnue/evaluate_nnue.cpp`）：PSQT 项（两方 PSQT 累加之差的一半）加层栈输出，除以 16（`OutputScale`）。本引擎把这两项分别乘以 `NNUEScale`/100 再除以 16，交给皮卡鱼原有的评估合成（复杂度、子力、乐观值、六十回合衰减，没有改）。
- 本站的修改（2026-11-27，完整补丁在最后）：
  1. 去掉皮卡鱼自带的 NNUE（HalfKAv2_hm 加威胁特征），以及局面类里只为它服务的威胁追踪和镜像判断；
  2. 新的网络实现：累加器按需增量更新（向前、向后），己方将帅移动后经 Finny 表刷新；
  3. 网络输出先乘 UCI 选项 `NNUEScale`（百分比，默认 79）再交给搜索：皮卡鱼搜索里的各种裕量是按它自带网络的分值单位调的，换用别的网络要有自己的缩放系数；
  4. 单线程运行（网页里没有跨源隔离，用不了多线程）：搜索任务直接在当前线程上执行，UCI 命令循环在 WebAssembly 里用 Asyncify 等待网页发来的命令（本站此前移植皮卡鱼 2024-08-31、Fairy-Stockfish 时用的同一套做法）；
  5. WebAssembly 版不编 zstd 解压（`-DNO_ZSTD`），网络直接读未压缩的 `.nnue` 文件；原生版两种都能读；
  6. 调试命令 `nnparity <种子> <个数> <文件>`：随机走子（含悔棋）并写出网络的原始输出，用来和 Fairy-Stockfish 逐位对照；
  7. 引擎名称改为 KuihuaFish（见上），WebAssembly 文件名为 `kuihuafish*`，模块工厂函数名 `KuihuaFish`（网页里由 `kh-worker.js` 调用）。
  8. 一将一捉（2026-12-10，`src/position.cpp` 的 `detect_chases`）：皮卡鱼原来在循环里只要出现将军又不是每步都将，就直接判和；现在按中国象棋协会的规则把一将一捉算作长打：一方的着法要么将军、要么新捉同一个子（走完以后攻击、走之前没攻击），这一方判负；应将的一方从不因“捉”判负，双方都有将军时判和。长将、长捉的判法不变。和网页的判棋规则（`src/core/repetition.ts`）一致。
- 一致性检查：5000 个局面（随机走子、含悔棋和吃子，覆盖全部 8 个层栈），网络原始输出（PSQT 项和层栈输出）与原生 Fairy-Stockfish 完全相同；WebAssembly 的 SIMD 版和不带 SIMD 的版本输出与原生逐字节相同；`bench` 的节点数原生和 WebAssembly 相同（默认 NNUEScale 79 时 2447362；2026-12-10 改一将一捉以前是 2058612）；`go perft 5` = 133312995。
- 神经网络：`xiangqi-c07e94a5c7cb.nnue`，sha256 `c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11`，皮卡鱼开发组训练、按 CC0 发布，详见 [NNUE-LICENSE.md](NNUE-LICENSE.md)。网页上用的 `xiangqi-net.data` 就是这个文件 gzip 压缩后的结果，由网页解压后写入引擎的虚拟文件系统（文件名 `xiangqi-c07e94a5c7cb.nnue`，即默认网络名，不用再设 `EvalFile`）。
- 坐标：网页其余部分把行号记作 1–10，皮卡鱼记作 0–9，由 `kh-worker.js` 在两边换算。

## 编译方法

```
git clone https://github.com/official-pikafish/Pikafish && cd Pikafish
git checkout Pikafish-2026-09-06
git apply kuihuafish.patch              # 下方补丁
cd src && source <emsdk>/emsdk_env.sh   # Emscripten 7.0.1
./build-wasm.sh simd                    # -> ../out/kuihuafish.js / kuihuafish.wasm
LEGACY_WASM=<网页项目>/engine-src/legacy-wasm.sh ./build-wasm.sh nosimd
                                        # -> ../out/kuihuafish-nosimd.js / kuihuafish-nosimd.wasm
```

原生版：`cd src && make -j build ARCH=x86-64-avx2`（程序名仍是 `pikafish`；网络文件放在程序旁边，或用 `EvalFile` 指定）。

## 旧浏览器（不带 SIMD 的版本）

不带 SIMD 的版本用 `-mcpu=mvp` 编译、链接时加 `-sWASM_BIGINT=0`，再用网页项目的 `engine-src/legacy-wasm.sh` 处理：binaryen 把批量内存、符号扩展、饱和转换指令降为最基本的 WebAssembly（并按 MVP 校验），esbuild 把胶水 JS 降到 Chrome 58 / Safari 11 的语法，并补上 `globalThis` 和 `Array.prototype.at`。搜索结果和 SIMD 版完全一样（`bench` 节点数相同）。

## 补丁

对上游标签 `Pikafish-2026-09-06` 的完整补丁（`git apply kuihuafish.patch`；新文件 `src/nnue/features/half_ka_v2_fsf.h`、`src/build-wasm.sh`、`src/emscripten/utils.h`、`src/emscripten/preamble.js` 也在补丁里）：

```diff
diff --git a/hybrid/ABOUT-credit.md b/hybrid/ABOUT-credit.md
new file mode 100644
index 00000000..e9381683
--- /dev/null
+++ b/hybrid/ABOUT-credit.md
@@ -0,0 +1,17 @@
+# 关于页的署名（草稿，未改网页）
+
+假设引擎文件放在 `engine-kuihuafish/`（`kuihuafish.js`、`kuihuafish.wasm`、`kuihuafish-nosimd.js`、`kuihuafish-nosimd.wasm`、`COPYING.md`、`SOURCE.md`、`NNUE-LICENSE.md`），网络沿用现有的 `engine/xiangqi-net.data`。
+
+**引擎一行：**
+
+> **葵花鱼（KuihuaFish）**（GPL-3.0）：皮卡鱼（<a href="https://github.com/official-pikafish/Pikafish" target="_blank">Pikafish</a>）2026-09-06 版的修改版，用 <a href="https://github.com/fairy-stockfish/Fairy-Stockfish" target="_blank">Fairy-Stockfish</a> 的中国象棋神经网络做评估，本站编译成单线程 WebAssembly。搜索来自皮卡鱼（the Pikafish developers），评估的实现参照 Fairy-Stockfish（Fabian Fichter 等）。许可证全文见 <a href="./engine-kuihuafish/COPYING.md" target="_blank">engine-kuihuafish/COPYING.md</a>，对应源码与修改说明见 <a href="./engine-kuihuafish/SOURCE.md" target="_blank">engine-kuihuafish/SOURCE.md</a>。
+
+**网络一行（也替换现有那一行“中国象棋 NNUE 网络 xiangqi-c07e94a5c7cb（Fairy-Stockfish-NNUE 发行版，GPL-3.0）”）：**
+
+> **中国象棋 NNUE 网络** xiangqi-c07e94a5c7cb（皮卡鱼开发组训练，CC0 公有领域，经 <a href="https://github.com/fairy-stockfish/Fairy-Stockfish-NNUE" target="_blank">Fairy-Stockfish-NNUE</a> 发布）：Fairy-Stockfish 和葵花鱼共用。许可依据见 <a href="./engine-kuihuafish/NNUE-LICENSE.md" target="_blank">engine-kuihuafish/NNUE-LICENSE.md</a>。
+
+**页面开头那段（“所有计算都在你的设备上完成：……”）里对应的说法：**
+
+> “小葵花引擎”两档电脑和分析棋盘用葵花鱼（皮卡鱼的修改版，配合同一个中国象棋神经网络，不再另外下载约 22 MB 的皮卡鱼网络）。
+
+注：如果改用葵花鱼，现有 `engine-pf/`（皮卡鱼 2024-08-31 与它自带的、非商用的 pikafish.nnue）就不再需要，关于页里 “Pikafish 神经网络（同版本发行的 pikafish.nnue）……未经许可不得商用” 那一行也可以删掉。worker 可以照 `engine-pf/pf-worker.js` 写：文件名换成 `kuihuafish*`，工厂函数 `PFEngine` 换成 `KuihuaFish`，网络写成 `/xiangqi-c07e94a5c7cb.nnue`（默认网络名，不用设 `EvalFile`），坐标换算不变。
diff --git a/hybrid/NNUE-LICENSE.md b/hybrid/NNUE-LICENSE.md
new file mode 100644
index 00000000..53750f3a
--- /dev/null
+++ b/hybrid/NNUE-LICENSE.md
@@ -0,0 +1,16 @@
+# 神经网络许可说明（CC0 1.0）
+
+葵花鱼（KuihuaFish，皮卡鱼的修改版，用 Fairy-Stockfish 的中国象棋神经网络做评估）使用的神经网络 `xiangqi-c07e94a5c7cb.nnue`（本站文件名 `xiangqi-net.data`，为同一文件的 gzip 压缩；Fairy-Stockfish 引擎用的也是它）：
+
+- 来源：Fairy-Stockfish-NNUE 发行版，标签 `xiangqi-c07e94a5c7cb`
+  https://github.com/fairy-stockfish/Fairy-Stockfish-NNUE/releases/tag/xiangqi-c07e94a5c7cb
+- sha256（未压缩）：`c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11`
+- 作者：皮卡鱼开发组（the Pikafish developers）。Fairy-Stockfish 的网络列表 https://fairy-stockfish.github.io/nnue/ 上，xiangqi 一行写的是 “xiangqi-c07e94a5c7cb.nnue | +914 | 2025/10/31 | the Pikafish developers”。
+- 许可：CC0 1.0（公有领域贡献）。依据是皮卡鱼官方网络仓库的说明（https://github.com/official-pikafish/Networks ，README.md，2025-11-01 提交 `a238f8d`）原文：
+
+  > However, the weights we train for the xiangqi variant of the Fairy-Stockfish are licensed under CC0 license. Even though they are derived from the Pikafish training data and follow the same training procedure, they are not constrained by this license.
+
+  （其中 “this license” 指同一页上皮卡鱼自带网络 pikafish.nnue 的非商用许可。）CC0 全文：https://creativecommons.org/publicdomain/zero/1.0/legalcode （皮卡鱼的说明链接到 https://github.com/official-stockfish/networks/blob/master/LICENSE ，即 CC0 1.0 全文）。
+
+- 注意：Fairy-Stockfish 网站自己的 CC0 声明（“All networks with a date in 2026 or later are published under CC0 license.”）只覆盖 2026 年及以后的网络，这个网络的日期是 2025/10/31，所以 CC0 的依据是上面皮卡鱼开发组的声明，而不是 Fairy-Stockfish 网站那一句。Fairy-Stockfish-NNUE 仓库本身的 Copying.txt 是 GPL-3.0（针对仓库里的代码与发行包）。
+- 训练数据：皮卡鱼说明其网络用 Pika Xiangqi Zero 项目提供的数据训练，该数据以 ODbL 发布（https://www.kaggle.com/datasets/pikacat/px0data ）。
diff --git a/hybrid/SOURCE.head.md b/hybrid/SOURCE.head.md
new file mode 100644
index 00000000..fb363a62
--- /dev/null
+++ b/hybrid/SOURCE.head.md
@@ -0,0 +1,41 @@
+# 葵花鱼（KuihuaFish）引擎源码说明（GPL-3.0）
+
+**葵花鱼（KuihuaFish）是皮卡鱼（[Pikafish](https://github.com/official-pikafish/Pikafish)）的修改版，用 [Fairy-Stockfish](https://github.com/fairy-stockfish/Fairy-Stockfish) 的中国象棋神经网络做评估。** 搜索沿用皮卡鱼，评估部分按 Fairy-Stockfish 的网络格式重写。网页用的 `kuihuafish.js` / `kuihuafish.wasm`（以及不带 SIMD 的 `kuihuafish-nosimd.js` / `kuihuafish-nosimd.wasm`）是它编译成的单线程 WebAssembly，按 GNU GPL v3 发布（许可证全文：[COPYING.md](COPYING.md)）。按 GPL-3.0 第 5a 条，引擎的 UCI 名称写明了修改：`id name KuihuaFish dev-日期 (modified Pikafish-2026-09-06, Fairy-Stockfish xiangqi NNUE)`，`id author the Pikafish developers (see AUTHORS file), modified 2026-11-27`。
+
+## 对应源码
+
+- 搜索与引擎框架：https://github.com/official-pikafish/Pikafish ，标签 `Pikafish-2026-09-06`，提交 `@BASE_COMMIT@`。
+- 评估：按 Fairy-Stockfish（https://github.com/fairy-stockfish/Fairy-Stockfish ，提交 `84dd49a4bd00b9959b07e1b917d362c46e6f6d75`，GPL-3.0）的中国象棋 NNUE 格式和算法，在皮卡鱼的 NNUE 代码里重新实现：
+  - 输入特征 HalfKAv2（Fairy-Stockfish `src/nnue/features/half_ka_v2_variants.cpp`，下标的计算在 `src/variant.cpp` 的 `Variant::conclude()`）：9 个将位桶 × 13 个棋子平面 × 90 格 = 10530 维；黑方视角只上下翻转；
+  - 特征变换（`src/nnue/nnue_feature_transformer.h`）：16 位权重，每方 512 维，输出截断到 0..127；8 个 PSQT 桶；
+  - 网络结构（`src/nnue/nnue_architecture.h`）：1024 → 16 → 32 → 1，8 个层栈，按棋子数选桶 `(棋子数 − 1) × 8 / 32`；
+  - 网络输出（`src/nnue/evaluate_nnue.cpp`）：PSQT 项（两方 PSQT 累加之差的一半）加层栈输出，除以 16（`OutputScale`）。本引擎把这两项分别乘以 `NNUEScale`/100 再除以 16，交给皮卡鱼原有的评估合成（复杂度、子力、乐观值、六十回合衰减，没有改）。
+- 本站的修改（2026-11-27，完整补丁在最后）：
+  1. 去掉皮卡鱼自带的 NNUE（HalfKAv2_hm 加威胁特征），以及局面类里只为它服务的威胁追踪和镜像判断；
+  2. 新的网络实现：累加器按需增量更新（向前、向后），己方将帅移动后经 Finny 表刷新；
+  3. 网络输出先乘 UCI 选项 `NNUEScale`（百分比，默认 @SCALE@）再交给搜索：皮卡鱼搜索里的各种裕量是按它自带网络的分值单位调的，换用别的网络要有自己的缩放系数；
+  4. 单线程运行（网页里没有跨源隔离，用不了多线程）：搜索任务直接在当前线程上执行，UCI 命令循环在 WebAssembly 里用 Asyncify 等待网页发来的命令（与 engine-pf 的皮卡鱼 2024-08-31 相同的做法）；
+  5. WebAssembly 版不编 zstd 解压（`-DNO_ZSTD`），网络直接读未压缩的 `.nnue` 文件；原生版两种都能读；
+  6. 调试命令 `nnparity <种子> <个数> <文件>`：随机走子（含悔棋）并写出网络的原始输出，用来和 Fairy-Stockfish 逐位对照；
+  7. 引擎名称改为 KuihuaFish（见上），WebAssembly 文件名为 `kuihuafish*`，模块工厂函数名 `KuihuaFish`（用法与 engine-pf 的 `PFEngine` 相同）。
+- 一致性检查：5000 个局面（随机走子、含悔棋和吃子，覆盖全部 8 个层栈），网络原始输出（PSQT 项和层栈输出）与原生 Fairy-Stockfish 完全相同；WebAssembly 的 SIMD 版和不带 SIMD 的版本输出与原生逐字节相同；`bench` 的节点数原生和 WebAssembly 相同（默认 NNUEScale 79 时 2058612）；`go perft 5` = 133312995。
+- 神经网络：`xiangqi-c07e94a5c7cb.nnue`，sha256 `c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11`，皮卡鱼开发组训练、按 CC0 发布，详见 [NNUE-LICENSE.md](NNUE-LICENSE.md)。网页上用的 `xiangqi-net.data` 就是这个文件 gzip 压缩后的结果，由网页解压后写入引擎的虚拟文件系统（文件名 `xiangqi-c07e94a5c7cb.nnue`，即默认网络名，不用再设 `EvalFile`）。
+- 坐标：网页其余部分把行号记作 1–10，皮卡鱼记作 0–9，由 worker 在两边换算（同 engine-pf）。
+
+## 编译方法
+
+```
+git clone https://github.com/official-pikafish/Pikafish && cd Pikafish
+git checkout Pikafish-2026-09-06
+git apply kuihuafish.patch              # 下方补丁
+cd src && source <emsdk>/emsdk_env.sh   # Emscripten 7.0.1
+./build-wasm.sh simd                    # -> ../out/kuihuafish.js / kuihuafish.wasm
+LEGACY_WASM=<网页项目>/engine-src/legacy-wasm.sh ./build-wasm.sh nosimd
+                                        # -> ../out/kuihuafish-nosimd.js / kuihuafish-nosimd.wasm
+```
+
+原生版：`cd src && make -j build ARCH=x86-64-avx2`（程序名仍是 `pikafish`；网络文件放在程序旁边，或用 `EvalFile` 指定）。
+
+## 旧浏览器（不带 SIMD 的版本）
+
+不带 SIMD 的版本用 `-mcpu=mvp` 编译、链接时加 `-sWASM_BIGINT=0`，再用网页项目的 `engine-src/legacy-wasm.sh` 处理：binaryen 把批量内存、符号扩展、饱和转换指令降为最基本的 WebAssembly（并按 MVP 校验），esbuild 把胶水 JS 降到 Chrome 58 / Safari 11 的语法，并补上 `globalThis` 和 `Array.prototype.at`。搜索结果和 SIMD 版完全一样（`bench` 节点数相同）。
diff --git a/hybrid/make-dist.sh b/hybrid/make-dist.sh
new file mode 100755
index 00000000..decfbf52
--- /dev/null
+++ b/hybrid/make-dist.sh
@@ -0,0 +1,24 @@
+#!/bin/bash
+# Writes the source notes for the WebAssembly package into ../out:
+#   kuihuafish.patch  full patch against the upstream tag (git apply)
+#   SOURCE.md     source/build notes with the full patch and the new files
+set -e
+cd "$(dirname "$0")/.."
+BASE=Pikafish-2026-09-06
+BASE_COMMIT=$(git rev-parse "$BASE^{commit}")
+OUT=out
+mkdir -p $OUT
+git diff --binary "$BASE" HEAD -- . ':(exclude)hybrid' > $OUT/kuihuafish.patch
+SCALE=$(grep -o 'int Eval::NNUEScale = [0-9]*' src/evaluate.cpp | grep -o '[0-9]*$')
+{
+  sed -e "s/@BASE_COMMIT@/$BASE_COMMIT/g" -e "s/@SCALE@/$SCALE/g" -e "s/@HEAD@/$(git rev-parse --short HEAD)/g" hybrid/SOURCE.head.md
+  echo
+  echo '## 补丁'
+  echo
+  echo '对上游标签 `'"$BASE"'` 的完整补丁（`git apply kuihuafish.patch`；新文件 `src/nnue/features/half_ka_v2_fsf.h`、`src/build-wasm.sh`、`src/emscripten/utils.h`、`src/emscripten/preamble.js` 也在补丁里）：'
+  echo
+  echo '```diff'
+  cat $OUT/kuihuafish.patch
+  echo '```'
+} > $OUT/SOURCE.md
+ls -la $OUT/kuihuafish.patch $OUT/SOURCE.md
diff --git a/scripts/net.sh b/scripts/net.sh
index 8f17c907..e6dea92b 100644
--- a/scripts/net.sh
+++ b/scripts/net.sh
@@ -1,33 +1,14 @@
 #!/bin/sh
 
-# download commands with a 5min time-out to ensure things fail if the server stalls
-wget_or_curl=$( (command -v wget >/dev/null 2>&1 && echo "wget -qO- --timeout=300 --tries=1") ||
-  (command -v curl >/dev/null 2>&1 && echo "curl -skL --max-time 300"))
-
-fetch_network() {
-  _filename="pikafish.nnue"
-
-  if [ -f "$_filename" ]; then
-    echo "Exists $_filename, skipping download"
-    return
-  fi
-
-  if [ -z "$wget_or_curl" ]; then
-    >&2 printf "%s\n" "Neither wget or curl is installed." \
-      "Install one of these tools to download NNUE files automatically."
-    exit 1
-  fi
-
-  url="https://github.com/official-pikafish/Networks/releases/download/master-net/$_filename"
-    echo "Downloading from $url ..."
-    if $wget_or_curl "$url" > "$_filename"; then
-      echo "Successfully downloaded $_filename"
-    else
-      # Download was not successful, return false.
-      rm -f $_filename
-      echo "Failed to download $_filename from $url"
-      return 1
-    fi
-}
-
-$call fetch_network
+# This build uses the Fairy-Stockfish xiangqi network (CC0), which is not
+# downloaded automatically. Get it from
+#   https://github.com/fairy-stockfish/Fairy-Stockfish-NNUE (xiangqi-c07e94a5c7cb.nnue)
+# sha256 c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11
+# and place it next to the binary or point the UCI option EvalFile to it.
+
+_filename="xiangqi-c07e94a5c7cb.nnue"
+if [ -f "$_filename" ]; then
+  echo "Exists $_filename"
+else
+  echo "Note: $_filename not found (needed at run time, not for building)"
+fi
diff --git a/src/build-wasm.sh b/src/build-wasm.sh
new file mode 100755
index 00000000..933b3252
--- /dev/null
+++ b/src/build-wasm.sh
@@ -0,0 +1,51 @@
+#!/bin/bash
+# KuihuaFish (葵花鱼: Pikafish search + Fairy-Stockfish xiangqi network) -> single-threaded WebAssembly
+#   ./build-wasm.sh simd    -> ../out/kuihuafish.js / kuihuafish.wasm (WebAssembly SIMD)
+#   ./build-wasm.sh nosimd  -> ../out/kuihuafish-nosimd.js / kuihuafish-nosimd.wasm
+#                              (MVP WebAssembly, legacy glue JS for old browsers)
+# The no-SIMD build is linked with -sWASM_BIGINT=0 and post-processed by the
+# web app's engine-src/legacy-wasm.sh (path in LEGACY_WASM).
+set -e
+VARIANT=${1:-simd}
+EMSDK_ENV=${EMSDK_ENV:-/home/user/build/emsdk/emsdk_env.sh}
+LEGACY_WASM=${LEGACY_WASM:-/home/user/yijian-xiangqi-prototype/xiangqi-web/engine-src/legacy-wasm.sh}
+OUTDIR=${OUTDIR:-../out}
+source "$EMSDK_ENV" >/dev/null 2>&1
+cd "$(dirname "$0")"
+# zstd (external/) is not needed: the network is loaded uncompressed
+SRCS=$(find . \( -path './external' -o -path './universal' -o -path './temp_builds' -o -path './wasm-obj' \) -prune -o -name '*.cpp' -print | sed 's|^\./||' | sort)
+CXXFLAGS="-std=c++17 -O3 -funroll-loops -DNDEBUG -DSINGLE_THREAD -DIS_64BIT -DNO_PREFETCH -DUSE_POPCNT -DNO_ZSTD -fno-exceptions -Wno-deprecated"
+LDFLAGS=""
+OUT=kuihuafish
+if [ "$VARIANT" = simd ]; then
+  CXXFLAGS="$CXXFLAGS -msimd128 -msse -msse2 -msse3 -mssse3 -msse4.1 -DUSE_SSE2 -DUSE_SSSE3 -DUSE_SSE41"
+else
+  OUT=kuihuafish-nosimd
+  CXXFLAGS="$CXXFLAGS -mcpu=mvp"
+  LDFLAGS="-sWASM_BIGINT=0"
+fi
+mkdir -p wasm-obj/$VARIANT "$OUTDIR"
+OBJS=""
+for f in $SRCS; do
+  o=wasm-obj/$VARIANT/$(echo $f | tr '/' '_' | sed 's/\.cpp$/.o/')
+  em++ $CXXFLAGS -c $f -o $o &
+  OBJS="$OBJS $o"
+  while [ $(jobs -r | wc -l) -ge ${JOBS:-4} ]; do sleep 0.2; done
+done
+wait
+LINKDIR=wasm-obj/$VARIANT/link
+mkdir -p $LINKDIR
+em++ $CXXFLAGS $LDFLAGS $OBJS -o $LINKDIR/$OUT.js \
+  --pre-js emscripten/preamble.js \
+  -s MODULARIZE=1 -s EXPORT_NAME=KuihuaFish -s ENVIRONMENT=web,worker,node \
+  -s ASYNCIFY=1 -s 'ASYNCIFY_IMPORTS=["emscripten_utils_getline_impl"]' \
+  -s ASYNCIFY_IGNORE_INDIRECT=1 \
+  -s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=67108864 -s MAXIMUM_MEMORY=1073741824 -s STACK_SIZE=8388608 \
+  -s FILESYSTEM=1 -s FORCE_FILESYSTEM=1 -s 'EXPORTED_RUNTIME_METHODS=["FS","HEAPU8"]' \
+  -s ALLOW_UNIMPLEMENTED_SYSCALLS -s ASSERTIONS=0 --closure 0
+if [ "$VARIANT" = simd ]; then
+  cp $LINKDIR/$OUT.js $LINKDIR/$OUT.wasm "$OUTDIR"/
+  ls -la "$OUTDIR/$OUT.js" "$OUTDIR/$OUT.wasm"
+else
+  bash "$LEGACY_WASM" $LINKDIR/$OUT.js $LINKDIR/$OUT.wasm "$OUTDIR/$OUT.js" "$OUTDIR/$OUT.wasm"
+fi
diff --git a/src/emscripten/preamble.js b/src/emscripten/preamble.js
new file mode 100644
index 00000000..513b9d87
--- /dev/null
+++ b/src/emscripten/preamble.js
@@ -0,0 +1,22 @@
+// Single-threaded preamble: commands are queued from JS and consumed by the
+// Asyncify-suspended UCI loop; output lines go to registered listeners.
+class Queue {
+  constructor() { this.getter = null; this.list = []; }
+  async get() {
+    if (this.list.length > 0) return this.list.shift();
+    return await new Promise((resolve) => (this.getter = resolve));
+  }
+  put(x) {
+    if (this.getter) { const g = this.getter; this.getter = null; g(x); return; }
+    this.list.push(x);
+  }
+}
+Module["queue"] = new Queue();
+Module["postMessage"] = (cmd) => Module["queue"].put(cmd);
+const listeners = [];
+Module["addMessageListener"] = (l) => listeners.push(l);
+Module["removeMessageListener"] = (l) => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
+Module["print"] = Module["printErr"] = (data) => {
+  if (listeners.length === 0) { console.log(data); return; }
+  for (const l of listeners) l(data);
+};
diff --git a/src/emscripten/utils.h b/src/emscripten/utils.h
new file mode 100644
index 00000000..68612526
--- /dev/null
+++ b/src/emscripten/utils.h
@@ -0,0 +1,22 @@
+#include <emscripten.h>
+#include <string>
+
+EM_JS(const char*, emscripten_utils_getline_impl, (), {
+  const toHeap = (js_str) => {
+    const num_bytes = lengthBytesUTF8(js_str) + 1;
+    const ptr = _malloc(num_bytes);
+    stringToUTF8(js_str, ptr, num_bytes);
+    return ptr;
+  };
+
+  return Asyncify.handleAsync(async () => {
+    const command = await Module["queue"].get();
+    return toHeap(command);
+  });
+});
+
+void emscripten_utils_getline(std::string& result) {
+  const char* ptr = emscripten_utils_getline_impl();
+  result = ptr;
+  std::free((void*)ptr);
+}
diff --git a/src/engine.cpp b/src/engine.cpp
index 37b15968..5e0e47d1 100644
--- a/src/engine.cpp
+++ b/src/engine.cpp
@@ -21,6 +21,7 @@
 #include <algorithm>
 #include <cassert>
 #include <filesystem>
+#include <fstream>
 #include <deque>
 #include <iostream>
 #include <memory>
@@ -30,6 +31,8 @@
 #include <vector>
 
 #include "evaluate.h"
+#include "nnue/nnue_accumulator.h"
+#include "movegen.h"
 #include "misc.h"
 #include "nnue/network.h"
 #include "nnue/nnue_common.h"
@@ -114,6 +117,12 @@ Engine::Engine(std::optional<std::filesystem::path> path) :
           return std::nullopt;
       }));
 
+    options.add(  //
+      "NNUEScale", Option(Eval::NNUEScale, 10, 400, [](const Option& o) {
+          Eval::NNUEScale = int(o);
+          return std::nullopt;
+      }));
+
     threads.clear();
     threads.ensure_network_replicated();
     resize_threads();
@@ -303,6 +312,77 @@ void Engine::trace_eval() const {
     sync_cout << "\n" << Eval::trace(p, *network) << sync_endl;
 }
 
+void Engine::nn_parity(u64 seed, int count, const std::string& outPath) const {
+    verify_network();
+
+    const auto& net          = *network;
+    auto        accumulators = std::make_unique<Eval::NNUE::AccumulatorStack>();
+    auto        caches       = std::make_unique<Eval::NNUE::AccumulatorCaches>(net);
+    PRNG        rng(seed ? seed : 1);
+    std::ofstream out(outPath);
+    int           written = 0;
+
+    while (written < count)
+    {
+        std::deque<StateInfo> sts(1);
+        std::vector<Move>     moves;
+        Position              p;
+        p.set(StartFEN, &sts.back());
+        accumulators->reset();
+
+        const int steps = 20 + int(rng.rand<u64>() % 300);
+        for (int i = 0; i < steps && written < count; ++i)
+        {
+            const u64 r = rng.rand<u64>() % 100;
+            if (r < 25 && !moves.empty())
+            {
+                p.undo_move(moves.back());
+                moves.pop_back();
+                sts.pop_back();
+                accumulators->pop();
+            }
+            else
+            {
+                MoveList<LEGAL> legal(p);
+                if (legal.size() == 0 || moves.size() + 2 >= Eval::NNUE::AccumulatorStack::MaxSize)
+                {
+                    if (moves.empty())
+                        break;
+                    p.undo_move(moves.back());
+                    moves.pop_back();
+                    sts.pop_back();
+                    accumulators->pop();
+                    continue;
+                }
+                std::vector<Move> caps, all;
+                for (const auto& m : legal)
+                {
+                    all.push_back(m);
+                    if (p.capture(m))
+                        caps.push_back(m);
+                }
+                const bool takeCap = !caps.empty() && rng.rand<u64>() % 100 < 35;
+                const auto& pool   = takeCap ? caps : all;
+                Move        m      = pool[rng.rand<u64>() % pool.size()];
+                sts.emplace_back();
+                Dirties& d = accumulators->push();
+                p.do_move(m, sts.back(), p.gives_check(m), d, nullptr, nullptr);
+                moves.push_back(m);
+            }
+
+            if (rng.rand<u64>() % 100 < 40)
+            {
+                auto [psqt, positional] = net.evaluate(p, *accumulators, *caches);
+                const int bucket =
+                  Eval::NNUE::PSQFeatureSet::make_layer_stack_bucket(p.count<ALL_PIECES>());
+                out << p.fen() << ";" << bucket << ";" << psqt << ";" << positional << "\n";
+                ++written;
+            }
+        }
+    }
+    sync_cout << "nnparity wrote " << written << " positions to " << outPath << sync_endl;
+}
+
 const OptionsMap& Engine::get_options() const { return options; }
 OptionsMap&       Engine::get_options() { return options; }
 
diff --git a/src/engine.h b/src/engine.h
index 7ae62b14..b7126e82 100644
--- a/src/engine.h
+++ b/src/engine.h
@@ -101,6 +101,9 @@ class Engine {
     // utility functions
 
     void trace_eval() const;
+    // Debug: random walks with incremental accumulator updates, writes
+    // "fen;bucket;psqt;positional" lines (raw network outputs) for parity tests
+    void nn_parity(u64 seed, int count, const std::string& outPath) const;
 
     const OptionsMap& get_options() const;
     OptionsMap&       get_options();
diff --git a/src/evaluate.cpp b/src/evaluate.cpp
index 828f76ac..8c9acbe5 100644
--- a/src/evaluate.cpp
+++ b/src/evaluate.cpp
@@ -26,6 +26,7 @@
 #include <iostream>
 #include <memory>
 #include <sstream>
+#include <tuple>
 
 #include "misc.h"
 #include "nnue/network.h"
@@ -37,6 +38,23 @@
 
 namespace Stockfish {
 
+int Eval::NNUEScale = 79;
+
+namespace {
+
+// Network output in Fairy-Stockfish internal units, multiplied by NNUEScale
+std::tuple<Value, Value> scaled_nnue(const Eval::NNUE::Network&     network,
+                                     const Position&                pos,
+                                     Eval::NNUE::AccumulatorStack&  accumulators,
+                                     Eval::NNUE::AccumulatorCaches& caches) {
+    auto [psqtRaw, positionalRaw] = network.evaluate(pos, accumulators, caches);
+    constexpr i64 den             = i64(Eval::NNUE::OutputScale) * 100;
+    return {Value(i64(psqtRaw) * Eval::NNUEScale / den),
+            Value(i64(positionalRaw) * Eval::NNUEScale / den)};
+}
+
+}
+
 // Evaluate is the evaluator for the outer world. It returns a static evaluation
 // of the position from the point of view of the side to move.
 Value Eval::evaluate(const Eval::NNUE::Network&     network,
@@ -47,7 +65,7 @@ Value Eval::evaluate(const Eval::NNUE::Network&     network,
 
     assert(!pos.checkers());
 
-    auto [psqt, positional] = network.evaluate(pos, accumulators, caches);
+    auto [psqt, positional] = scaled_nnue(network, pos, accumulators, caches);
 
     Value nnue = psqt + positional;
 
@@ -86,9 +104,14 @@ std::string Eval::trace(Position& pos, const Eval::NNUE::Network& network) {
 
     ss << std::showpoint << std::showpos << std::fixed << std::setprecision(2) << std::setw(15);
 
-    auto [psqt, positional] = network.evaluate(pos, *accumulators, *caches);
+    auto [psqtRaw, positionalRaw] = network.evaluate(pos, *accumulators, *caches);
+    ss << "NNUE raw output          psqt " << psqtRaw << " positional " << positionalRaw
+       << " (side to move, Fairy-Stockfish units x " << NNUE::OutputScale << ")\n";
+
+    auto [psqt, positional] = scaled_nnue(network, pos, *accumulators, *caches);
     Value v                 = psqt + positional;
-    ss << "NNUE evaluation          " << v << " (side to move, internal units)\n";
+    ss << "NNUE evaluation          " << v << " (side to move, internal units, scale "
+       << NNUEScale << "%)\n";
     v = pos.side_to_move() == WHITE ? v : -v;
     ss << "NNUE evaluation        " << 0.01 * UCIEngine::to_cp(v, pos) << " (white side)\n";
 
diff --git a/src/evaluate.h b/src/evaluate.h
index 99de6408..f061f6ec 100644
--- a/src/evaluate.h
+++ b/src/evaluate.h
@@ -29,11 +29,9 @@ class Position;
 
 namespace Eval {
 
-// The default net name MUST follow the format nn-[SHA256 first 12 digits].nnue
-// for the build process (profile-build and fishtest) to work. Do not change the
-// name of the macro or the location where this macro is defined, as it is used
-// in the Makefile/Fishtest.
-#define EvalFileDefaultName "pikafish.nnue"
+// Default network: the Fairy-Stockfish xiangqi network (CC0, trained by the
+// Pikafish developers), https://github.com/fairy-stockfish/Fairy-Stockfish-NNUE
+#define EvalFileDefaultName "xiangqi-c07e94a5c7cb.nnue"
 
 namespace NNUE {
 class Network;
@@ -41,6 +39,11 @@ struct AccumulatorCaches;
 class AccumulatorStack;
 }
 
+// Multiplier (percent) applied to the network output before search uses it.
+// Search margins are in the units of Pikafish's own network, so a network from
+// another engine needs its own scale factor (UCI option NNUEScale).
+extern int NNUEScale;
+
 std::string trace(Position& pos, const Eval::NNUE::Network& network);
 
 Value evaluate(const NNUE::Network&           network,
diff --git a/src/misc.cpp b/src/misc.cpp
index 2ad82719..58fd9e1b 100644
--- a/src/misc.cpp
+++ b/src/misc.cpp
@@ -47,7 +47,9 @@
 #endif
 
 #include "types.h"
-#include "external/zstd.h"
+#ifndef NO_ZSTD
+    #include "external/zstd.h"
+#endif
 
 namespace Stockfish {
 
@@ -142,7 +144,9 @@ class Logger {
 //      Pikafish version
 std::string engine_version_info() {
     std::stringstream ss;
-    ss << "Pikafish " << version << std::setfill('0');
+    // KuihuaFish (葵花鱼): a modified version of Pikafish that evaluates with the
+    // Fairy-Stockfish xiangqi network (GPL-3.0 section 5a notice)
+    ss << "KuihuaFish " << version << std::setfill('0');
 
     if constexpr (version == "dev")
     {
@@ -173,12 +177,14 @@ std::string engine_version_info() {
 #endif
     }
 
+    ss << " (modified Pikafish-2026-09-06, Fairy-Stockfish xiangqi NNUE)";
+
     return ss.str();
 }
 
 std::string engine_info(bool to_uci) {
     return engine_version_info() + (to_uci ? "\nid author " : " by ")
-         + "the Pikafish developers (see AUTHORS file)";
+         + "the Pikafish developers (see AUTHORS file), modified 2026-12-10";
 }
 
 
@@ -635,6 +641,7 @@ void set_console_utf8() {
 #endif
 }
 
+#ifndef NO_ZSTD
 std::stringstream read_compressed_nnue(const std::filesystem::path& fpath) {
     std::stringstream ss;
 
@@ -668,5 +675,6 @@ std::stringstream read_compressed_nnue(const std::filesystem::path& fpath) {
 
     return ss;
 }
+#endif
 
 }  // namespace Stockfish
diff --git a/src/misc.h b/src/misc.h
index 9ae46a8e..1c3b4b65 100644
--- a/src/misc.h
+++ b/src/misc.h
@@ -598,7 +598,9 @@ void move_to_front(std::vector<T>& vec, Predicate pred) {
 
 void set_console_utf8();
 
+#ifndef NO_ZSTD
 std::stringstream read_compressed_nnue(const std::filesystem::path& fpath);
+#endif
 }  // namespace Stockfish
 
 #endif  // #ifndef MISC_H_INCLUDED
diff --git a/src/nnue/features/full_threats.cpp b/src/nnue/features/full_threats.cpp
deleted file mode 100644
index 2e5f7c51..00000000
--- a/src/nnue/features/full_threats.cpp
+++ /dev/null
@@ -1,221 +0,0 @@
-/*
-  Stockfish, a UCI chess playing engine derived from Glaurung 2.1
-  Copyright (C) 2004-2026 The Stockfish developers (see AUTHORS file)
-
-  Stockfish is free software: you can redistribute it and/or modify
-  it under the terms of the GNU General Public License as published by
-  the Free Software Foundation, either version 3 of the License, or
-  (at your option) any later version.
-
-  Stockfish is distributed in the hope that it will be useful,
-  but WITHOUT ANY WARRANTY; without even the implied warranty of
-  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
-  GNU General Public License for more details.
-
-  You should have received a copy of the GNU General Public License
-  along with this program.  If not, see <http://www.gnu.org/licenses/>.
-*/
-
-// Definition of input features FullThreats of NNUE evaluation function
-
-#include "full_threats.h"
-
-#include <array>
-#include <cstdint>
-#include <utility>
-
-#include "../../attacks.h"
-#include "../../bitboard.h"
-#include "../../misc.h"
-#include "../../position.h"
-#include "../../types.h"
-#include "../nnue_common.h"
-#include "half_ka_v2_hm.h"
-
-namespace Stockfish::Eval::NNUE::Features {
-
-// Lookup array for indexing threats
-auto ThreatOffsets = []() {
-    MultiArray<u16, PIECE_NB, SQUARE_NB, SQUARE_NB, PIECE_NB> ThreatOffsets{};
-    // clang-format off
-    constexpr bool ValidPairs[PIECE_NB][PIECE_NB] = {
-      //    R   A   C   P   N   B   K   _   r   a   c   p   n   b   k
-      { 0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0}, // _
-      { 0,  1,  1,  1,  1,  1,  1,  1,  0,  1,  1,  1,  1,  1,  1,  0}, // R
-      { 0,  1,  1,  1,  0,  1,  0,  0,  0,  1,  0,  1,  1,  1,  0,  0}, // A
-      { 0,  1,  1,  1,  1,  1,  1,  1,  0,  1,  1,  1,  1,  1,  1,  0}, // C
-      { 0,  0,  0,  1,  1,  1,  1,  0,  0,  0,  1,  1,  1,  1,  1,  0}, // P
-      { 0,  1,  1,  1,  1,  1,  1,  1,  0,  1,  1,  1,  1,  1,  1,  0}, // N
-      { 0,  1,  0,  1,  1,  1,  1,  1,  0,  1,  0,  1,  1,  1,  0,  0}, // B
-      { 0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0}, // K
-      { 0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0}, // _
-      { 0,  1,  1,  1,  1,  1,  1,  0,  0,  1,  1,  1,  1,  1,  1,  1}, // r
-      { 0,  1,  0,  1,  1,  1,  0,  0,  0,  1,  1,  1,  0,  1,  0,  1}, // a
-      { 0,  1,  1,  1,  1,  1,  1,  0,  0,  1,  1,  1,  1,  1,  1,  1}, // c
-      { 0,  0,  1,  1,  1,  1,  1,  0,  0,  0,  0,  1,  1,  1,  1,  0}, // p
-      { 0,  1,  1,  1,  1,  1,  1,  0,  0,  1,  1,  1,  1,  1,  1,  1}, // n
-      { 0,  1,  0,  1,  1,  1,  0,  0,  0,  1,  0,  1,  1,  1,  1,  1}, // b
-      { 0,  0,  0,  1,  1,  1,  0,  0,  0,  0,  1,  1,  0,  1,  1,  0}, // k
-    };
-    // clang-format on
-
-    // Initialize threat offsets to be all Dimension
-    for (u8 i = 0; i < PIECE_NB; ++i)
-        for (u8 j = 0; j < SQUARE_NB; ++j)
-            for (u8 k = 0; k < SQUARE_NB; ++k)
-                for (u8 l = 0; l < PIECE_NB; ++l)
-                    ThreatOffsets[i][j][k][l] = FullThreats::Dimensions;
-
-    int cumulativeOffset = 0;
-    for (Piece attacker : HalfKAv2_hm::AllPieces)
-    {
-        PieceType pt = type_of(attacker);
-
-        for (Square from = SQ_A0; from <= SQ_I9; ++from)
-            if (HalfKAv2_hm::ValidBB[attacker] & from)
-            {
-                Bitboard attacks = Bitboard(0);
-                if (pt == PAWN)
-                    attacks = Attacks::attacks_bb<PAWN>(from, color_of(attacker));
-                else if (pt == CANNON)
-                    attacks = Attacks::sliding_attack<CANNON>(
-                      from, Attacks::unconstrained_attacks_bb<KING>(from));
-                else
-                    attacks = Attacks::PseudoAttacks[pt][from];
-
-                for (Piece attacked : HalfKAv2_hm::AllPieces)
-                    if (ValidPairs[attacker][attacked])
-                    {
-                        Bitboard targets = attacks & HalfKAv2_hm::ValidBB[attacked];
-                        while (targets)
-                        {
-                            Square to = pop_lsb(targets);
-
-                            // Some threats imply the existence of the corresponding ones in the opposite
-                            // direction. We filter them here to ensure only one such threat is active.
-                            bool enemy     = color_of(attacker) != color_of(attacked);
-                            bool same_file = file_of(from) == file_of(to);
-                            bool same_rank = rank_of(from) == rank_of(to);
-                            bool semi_excluded =
-                              pt == type_of(attacked)
-                              && (pt != PAWN || (enemy && same_file) || (!enemy && same_rank))
-                              && pt != KNIGHT;
-                            if (!semi_excluded || from > to)
-                                ThreatOffsets[attacker][from][to][attacked] = cumulativeOffset++;
-                        }
-                    }
-            }
-    }
-
-    return ThreatOffsets;
-}();
-
-// Index of a feature for a given king position and another piece on some square
-sf_always_inline IndexType FullThreats::make_index(
-  Color perspective, Piece attacker, Square from, Square to, Piece attacked, bool mirror) {
-    from = (Square) HalfKAv2_hm::IndexMap[mirror][perspective == BLACK][from];
-    to   = (Square) HalfKAv2_hm::IndexMap[mirror][perspective == BLACK][to];
-
-    if (perspective == BLACK)
-    {
-        attacker = ~attacker;
-        attacked = ~attacked;
-    }
-
-    return ThreatOffsets[attacker][from][to][attacked];
-}
-
-// Get a list of indices for active features in ascending order
-void FullThreats::append_active_indices(Color perspective, const Position& pos, IndexList& active) {
-    const Square ksq  = pos.king_square(perspective);
-    const Square oksq = pos.king_square(~perspective);
-    auto& [_, mirror] =
-      HalfKAv2_hm::KingBuckets[ksq][oksq][HalfKAv2_hm::requires_mid_mirror(pos, perspective)];
-    Bitboard occupied = pos.pieces();
-
-    Bitboard bb = occupied;
-    while (bb)
-    {
-        Square    from     = pop_lsb(bb);
-        Piece     attacker = pos.piece_on(from);
-        PieceType pt       = type_of(attacker);
-        Color     c        = color_of(attacker);
-        Bitboard  attacks  = (pt == PAWN ? Attacks::attacks_bb<PAWN>(from, c)
-                                         : Attacks::attacks_bb(pt, from, occupied))
-                           & occupied;
-
-        while (attacks)
-        {
-            Square    to       = pop_lsb(attacks);
-            Piece     attacked = pos.piece_on(to);
-            IndexType index    = make_index(perspective, attacker, from, to, attacked, mirror);
-
-            active.push_back_if_lt(index, Dimensions);
-        }
-    }
-}
-
-// Get a list of indices for recently changed features
-void FullThreats::append_changed_indices(Color                   perspective,
-                                         bool                    mirror,
-                                         const DiffType&         diff,
-                                         IndexList&              removed,
-                                         IndexList&              added,
-                                         const ThreatWeightType* prefetchBase,
-                                         IndexType               prefetchStride) {
-    for (const auto& dirty : diff.list)
-    {
-        auto attacker = dirty.pc();
-        auto attacked = dirty.threatened_pc();
-        auto from     = dirty.pc_sq();
-        auto to       = dirty.threatened_sq();
-        auto add      = dirty.add();
-
-        auto&     insert = add ? added : removed;
-        IndexType index  = make_index(perspective, attacker, from, to, attacked, mirror);
-
-        if (prefetchBase)
-            prefetch<PrefetchRw::READ, PrefetchLoc::LOW>(reinterpret_cast<const void*>(
-              reinterpret_cast<uintptr_t>(prefetchBase) + uintptr_t(index) * prefetchStride));
-        insert.push_back_if_lt(index, Dimensions);
-    }
-}
-
-void FullThreats::append_changed_indices_both(bool                    white_mirror,
-                                              bool                    black_mirror,
-                                              const DiffType&         diff,
-                                              IndexList&              white_removed,
-                                              IndexList&              white_added,
-                                              IndexList&              black_removed,
-                                              IndexList&              black_added,
-                                              const ThreatWeightType* prefetchBase,
-                                              IndexType               prefetchStride) {
-
-    for (const auto& dirty : diff.list)
-    {
-        const Piece  attacker = dirty.pc();
-        const Piece  attacked = dirty.threatened_pc();
-        const Square from     = dirty.pc_sq();
-        const Square to       = dirty.threatened_sq();
-        const bool   add      = dirty.add();
-
-        auto& white_insert = add ? white_added : white_removed;
-        auto& black_insert = add ? black_added : black_removed;
-
-        const IndexType white_index = make_index(WHITE, attacker, from, to, attacked, white_mirror);
-        const IndexType black_index = make_index(BLACK, attacker, from, to, attacked, black_mirror);
-
-        if (prefetchBase)
-        {
-            prefetch<PrefetchRw::READ, PrefetchLoc::LOW>(reinterpret_cast<const void*>(
-              reinterpret_cast<uintptr_t>(prefetchBase) + uintptr_t(white_index) * prefetchStride));
-            prefetch<PrefetchRw::READ, PrefetchLoc::LOW>(reinterpret_cast<const void*>(
-              reinterpret_cast<uintptr_t>(prefetchBase) + uintptr_t(black_index) * prefetchStride));
-        }
-
-        white_insert.push_back_if_lt(white_index, Dimensions);
-        black_insert.push_back_if_lt(black_index, Dimensions);
-    }
-}
-
-}  // namespace Stockfish::Eval::NNUE::Features
diff --git a/src/nnue/features/full_threats.h b/src/nnue/features/full_threats.h
deleted file mode 100644
index 31507bb9..00000000
--- a/src/nnue/features/full_threats.h
+++ /dev/null
@@ -1,72 +0,0 @@
-/*
-  Stockfish, a UCI chess playing engine derived from Glaurung 2.1
-  Copyright (C) 2004-2026 The Stockfish developers (see AUTHORS file)
-  Stockfish is free software: you can redistribute it and/or modify
-  it under the terms of the GNU General Public License as published by
-  the Free Software Foundation, either version 3 of the License, or
-  (at your option) any later version.
-  Stockfish is distributed in the hope that it will be useful,
-  but WITHOUT ANY WARRANTY; without even the implied warranty of
-  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
-  GNU General Public License for more details.
-  You should have received a copy of the GNU General Public License
-  along with this program.  If not, see <http://www.gnu.org/licenses/>.
-*/
-
-//Definition of input features Full_Threats of NNUE evaluation function
-
-#ifndef NNUE_FEATURES_FULL_THREATS_INCLUDED
-#define NNUE_FEATURES_FULL_THREATS_INCLUDED
-
-#include "../../misc.h"
-#include "../../types.h"
-#include "../nnue_common.h"
-
-namespace Stockfish {
-class Position;
-}
-
-namespace Stockfish::Eval::NNUE::Features {
-
-class FullThreats {
-   public:
-    // Hash value embedded in the evaluation file
-    static constexpr u32 HashValue = 0x2e6b9d04u;
-
-    // Number of feature dimensions
-    static constexpr IndexType Dimensions = 45547;
-
-    // Maximum number of simultaneously active features.
-    static constexpr IndexType MaxActiveDimensions = 64;
-    using IndexList                                = ValueList<u16, MaxActiveDimensions>;
-    using DiffType                                 = DirtyThreats;
-
-    static IndexType
-    make_index(Color perspective, Piece attkr, Square from, Square to, Piece attkd, bool mirror);
-
-    // Get a list of indices for active features
-    static void append_active_indices(Color perspective, const Position& pos, IndexList& active);
-
-    // Get a list of indices for recently changed features
-    static void append_changed_indices(Color                   perspective,
-                                       bool                    mirror,
-                                       const DiffType&         diff,
-                                       IndexList&              removed,
-                                       IndexList&              added,
-                                       const ThreatWeightType* prefetchBase   = nullptr,
-                                       IndexType               prefetchStride = 0);
-
-    static void append_changed_indices_both(bool                    white_mirror,
-                                            bool                    black_mirror,
-                                            const DiffType&         diff,
-                                            IndexList&              white_removed,
-                                            IndexList&              white_added,
-                                            IndexList&              black_removed,
-                                            IndexList&              black_added,
-                                            const ThreatWeightType* prefetchBase   = nullptr,
-                                            IndexType               prefetchStride = 0);
-};
-
-}  // namespace Stockfish::Eval::NNUE::Features
-
-#endif  // #ifndef NNUE_FEATURES_FULL_THREATS_INCLUDED
diff --git a/src/nnue/features/half_ka_v2_fsf.h b/src/nnue/features/half_ka_v2_fsf.h
new file mode 100644
index 00000000..1c518769
--- /dev/null
+++ b/src/nnue/features/half_ka_v2_fsf.h
@@ -0,0 +1,134 @@
+/*
+  Stockfish, a UCI chess playing engine derived from Glaurung 2.1
+  Copyright (C) 2004-2026 The Stockfish developers (see AUTHORS file)
+
+  Stockfish is free software: you can redistribute it and/or modify
+  it under the terms of the GNU General Public License as published by
+  the Free Software Foundation, either version 3 of the License, or
+  (at your option) any later version.
+
+  Stockfish is distributed in the hope that it will be useful,
+  but WITHOUT ANY WARRANTY; without even the implied warranty of
+  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
+  GNU General Public License for more details.
+
+  You should have received a copy of the GNU General Public License
+  along with this program.  If not, see <http://www.gnu.org/licenses/>.
+*/
+
+// Input features of the Fairy-Stockfish xiangqi NNUE (HalfKAv2 "variants"
+// feature set of Fairy-Stockfish, src/nnue/features/half_ka_v2_variants.cpp),
+// specialised for the 9x10 xiangqi board.
+//
+// Fairy-Stockfish numbers the squares of a variant board as rank * 9 + file,
+// which is exactly the Pikafish square numbering. For the black perspective
+// only the rank is flipped (no file mirroring). The seven piece types get
+// planes in the order of Fairy-Stockfish's PieceType enum (ROOK, FERS,
+// CANNON, SOLDIER, HORSE, ELEPHANT), i.e. Pikafish's PieceType - 1, with the
+// king last; own and enemy king share one plane. The king bucket is the
+// index of the oriented own king square among the 9 palace squares.
+
+#ifndef NNUE_FEATURES_HALF_KA_V2_FSF_H_INCLUDED
+#define NNUE_FEATURES_HALF_KA_V2_FSF_H_INCLUDED
+
+#include <array>
+
+#include "../../bitboard.h"
+#include "../../misc.h"
+#include "../../types.h"
+#include "../nnue_common.h"
+
+namespace Stockfish {
+class Position;
+}
+
+namespace Stockfish::Eval::NNUE::Features {
+
+class HalfKAv2Fsf {
+   public:
+    // Hash value embedded in the evaluation file (Fairy-Stockfish HalfKAv2Variants)
+    static constexpr u32 HashValue = 0x5f234cb8u;
+
+    static constexpr IndexType SquareNb     = SQUARE_NB;  // 90
+    static constexpr IndexType PlaneNb      = 2 * 7 - 1;  // 13
+    static constexpr IndexType PieceIndices = PlaneNb * SquareNb;
+    static constexpr IndexType KingBucketNb = 9;
+
+    // Number of feature dimensions (10530)
+    static constexpr IndexType Dimensions = KingBucketNb * PieceIndices;
+
+    // Maximum number of simultaneously active features
+    static constexpr IndexType MaxActiveDimensions = 32;
+    using IndexList                                = ValueList<IndexType, MaxActiveDimensions>;
+
+    // Orient a square according to perspective (flip ranks for black)
+    static constexpr Square orient(Color perspective, Square s) {
+        return perspective == WHITE ? s : flip_rank(s);
+    }
+
+    // Offset of the king bucket for an oriented own king square
+    static constexpr auto KingBucketOffset = []() {
+        std::array<IndexType, SQUARE_NB> t{};
+        IndexType                        n = 0;
+        for (int s = 0; s < int(SQUARE_NB); ++s)
+        {
+            const int f = s % 9, r = s / 9;
+            t[s] = 0;
+            if (r <= 2 && f >= 3 && f <= 5)
+                t[s] = (n++) * PieceIndices;
+        }
+        return t;
+    }();
+
+    // Offset of the piece plane, per perspective and piece
+    static constexpr auto PlaneOffset = []() {
+        std::array<std::array<IndexType, PIECE_NB>, COLOR_NB> t{};
+        for (int c = 0; c < 2; ++c)
+            for (int pc = 0; pc < int(PIECE_NB); ++pc)
+            {
+                const int pt = pc & 7, pcColor = pc >> 3;
+                if (pt == 0 || pt > 7)
+                {
+                    t[c][pc] = 0;
+                    continue;
+                }
+                const int plane = pt == 7 ? 12 : 2 * (pt - 1) + (pcColor != c);
+                t[c][pc]        = IndexType(plane) * SquareNb;
+            }
+        return t;
+    }();
+
+    static IndexType king_offset(Color perspective, Square ksq) {
+        return KingBucketOffset[orient(perspective, ksq)];
+    }
+
+    static IndexType make_index(Color perspective, Square s, Piece pc, IndexType kOffset) {
+        return IndexType(orient(perspective, s)) + PlaneOffset[perspective][pc] + kOffset;
+    }
+
+    // Layer stack / PSQT bucket (Fairy-Stockfish: (pieces - 1) * 8 / 32)
+    static int make_layer_stack_bucket(int pieceCount) {
+        return std::min((pieceCount - 1) * 8 / 32, 7);
+    }
+
+    // A move of the own king changes the king bucket and requires a refresh
+    static bool requires_refresh(const DirtyPiece& dp, Color perspective) {
+        return dp.pc == make_piece(perspective, KING);
+    }
+
+    // Changed features for a move (no refresh needed)
+    static void append_changed_indices(Color             perspective,
+                                       IndexType         kOffset,
+                                       const DirtyPiece& dp,
+                                       IndexList&        removed,
+                                       IndexList&        added) {
+        removed.push_back(make_index(perspective, dp.from, dp.pc, kOffset));
+        added.push_back(make_index(perspective, dp.to, dp.pc, kOffset));
+        if (dp.remove_sq != SQ_NONE)
+            removed.push_back(make_index(perspective, dp.remove_sq, dp.remove_pc, kOffset));
+    }
+};
+
+}  // namespace Stockfish::Eval::NNUE::Features
+
+#endif  // #ifndef NNUE_FEATURES_HALF_KA_V2_FSF_H_INCLUDED
diff --git a/src/nnue/features/half_ka_v2_hm.cpp b/src/nnue/features/half_ka_v2_hm.cpp
deleted file mode 100644
index b8cb796d..00000000
--- a/src/nnue/features/half_ka_v2_hm.cpp
+++ /dev/null
@@ -1,136 +0,0 @@
-/*
-  Stockfish, a UCI chess playing engine derived from Glaurung 2.1
-  Copyright (C) 2004-2026 The Stockfish developers (see AUTHORS file)
-
-  Stockfish is free software: you can redistribute it and/or modify
-  it under the terms of the GNU General Public License as published by
-  the Free Software Foundation, either version 3 of the License, or
-  (at your option) any later version.
-
-  Stockfish is distributed in the hope that it will be useful,
-  but WITHOUT ANY WARRANTY; without even the implied warranty of
-  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
-  GNU General Public License for more details.
-
-  You should have received a copy of the GNU General Public License
-  along with this program.  If not, see <http://www.gnu.org/licenses/>.
-*/
-
-// Definition of input features HalfKAv2_hm of NNUE evaluation function
-
-#include "half_ka_v2_hm.h"
-
-#include "../../bitboard.h"
-#include "../../misc.h"
-#include "../../position.h"
-#include "../../types.h"
-#include "../nnue_common.h"
-
-namespace Stockfish::Eval::NNUE::Features {
-
-// Lookup array for indexing
-constexpr auto PSQOffsets = [] {
-    int cumulativeOffset = 0;
-
-    MultiArray<u16, PIECE_NB, SQUARE_NB> PSQOffsets{};
-    for (Piece pc : HalfKAv2_hm::AllPieces)
-        for (Square sq = SQ_A0; sq <= SQ_I9; ++sq)
-            if (HalfKAv2_hm::ValidBB[pc] & sq)
-                PSQOffsets[pc][sq] = cumulativeOffset++;
-    return PSQOffsets;
-}();
-
-bool HalfKAv2_hm::requires_mid_mirror(const Position& pos, Color c) {
-    return ((1ULL << 63) & pos.mid_encoding(c) & pos.mid_encoding(~c))
-        && (pos.mid_encoding(c) < BalanceEncoding
-            || (pos.mid_encoding(c) == BalanceEncoding && pos.mid_encoding(~c) < BalanceEncoding));
-}
-
-// Get attack bucket based on attack feature
-IndexType HalfKAv2_hm::make_attack_bucket(const Position& pos, Color c) {
-    static constexpr auto AttackBucket = []() {
-        MultiArray<int, 3, 3, 3> v{};
-        for (u8 rook = 0; rook <= 2; ++rook)
-            for (u8 knight = 0; knight <= 2; ++knight)
-                for (u8 cannon = 0; cannon <= 2; ++cannon)
-                    v[rook][knight][cannon] = bool(rook) * 2 + bool(knight + cannon);
-        return v;
-    }();
-
-    return AttackBucket[pos.count<ROOK>(c)][pos.count<KNIGHT>(c)][pos.count<CANNON>(c)];
-}
-
-// Get feature bucket
-std::tuple<int, bool, int> HalfKAv2_hm::make_feature_bucket(Color           perspective,
-                                                            const Position& pos) {
-    const Square ksq           = pos.king_square(perspective);
-    const Square oksq          = pos.king_square(~perspective);
-    auto [king_bucket, mirror] = KingBuckets[ksq][oksq][requires_mid_mirror(pos, perspective)];
-    auto attack_bucket         = make_attack_bucket(pos, perspective);
-    auto bucket                = king_bucket * 4 + attack_bucket;
-
-    return {bucket, mirror, attack_bucket};
-}
-
-// Get layer stack bucket
-IndexType HalfKAv2_hm::make_layer_stack_bucket(const Position& pos) {
-    static constexpr auto LayerStackBuckets = [] {
-        MultiArray<u8, 3, 3, 5, 5> v{};
-        for (u8 us_rook = 0; us_rook <= 2; ++us_rook)
-            for (u8 opp_rook = 0; opp_rook <= 2; ++opp_rook)
-                for (u8 us_knight_cannon = 0; us_knight_cannon <= 4; ++us_knight_cannon)
-                    for (u8 opp_knight_cannon = 0; opp_knight_cannon <= 4; ++opp_knight_cannon)
-                        v[us_rook][opp_rook][us_knight_cannon][opp_knight_cannon] = [&] {
-                            if (us_rook == opp_rook)
-                                return us_rook * 4
-                                     + int(us_knight_cannon + opp_knight_cannon >= 4) * 2
-                                     + int(us_knight_cannon == opp_knight_cannon);
-                            else if (us_rook == 2 && opp_rook == 1)
-                                return 12;
-                            else if (us_rook == 1 && opp_rook == 2)
-                                return 13;
-                            else if (us_rook > 0 && opp_rook == 0)
-                                return 14;
-                            else  // us_rook == 0 && opp_rook > 0
-                                return 15;
-                        }();
-        return v;
-    }();
-
-    Color us = pos.side_to_move();
-    return LayerStackBuckets[pos.count<ROOK>(us)][pos.count<ROOK>(~us)]
-                            [pos.count<KNIGHT>(us) + pos.count<CANNON>(us)]
-                            [pos.count<KNIGHT>(~us) + pos.count<CANNON>(~us)];
-}
-
-// Index of a feature for a given king position and another piece on some square
-IndexType HalfKAv2_hm::make_index(Color perspective, Square s, Piece pc, int bucket, bool mirror) {
-    s = (Square) HalfKAv2_hm::IndexMap[mirror][perspective == BLACK][s];
-
-    if (perspective == BLACK)
-        pc = ~pc;
-
-    return PSQOffsets[pc][s] + PS_NB * bucket;
-}
-
-// Get a list of indices for recently changed features
-void HalfKAv2_hm::append_changed_indices(Color           perspective,
-                                         int             bucket,
-                                         bool            mirror,
-                                         const DiffType& diff,
-                                         IndexList&      removed,
-                                         IndexList&      added) {
-    removed.push_back(make_index(perspective, diff.from, diff.pc, bucket, mirror));
-
-    if (diff.to != SQ_NONE)
-        added.push_back(make_index(perspective, diff.to, diff.pc, bucket, mirror));
-
-    if (diff.remove_sq != SQ_NONE)
-        removed.push_back(make_index(perspective, diff.remove_sq, diff.remove_pc, bucket, mirror));
-}
-
-bool HalfKAv2_hm::requires_refresh(const DiffType& diff, Color perspective) {
-    return diff.requires_refresh[perspective];
-}
-
-}  // namespace Stockfish::Eval::NNUE::Features
diff --git a/src/nnue/features/half_ka_v2_hm.h b/src/nnue/features/half_ka_v2_hm.h
deleted file mode 100644
index f35e766b..00000000
--- a/src/nnue/features/half_ka_v2_hm.h
+++ /dev/null
@@ -1,250 +0,0 @@
-/*
-  Stockfish, a UCI chess playing engine derived from Glaurung 2.1
-  Copyright (C) 2004-2026 The Stockfish developers (see AUTHORS file)
-
-  Stockfish is free software: you can redistribute it and/or modify
-  it under the terms of the GNU General Public License as published by
-  the Free Software Foundation, either version 3 of the License, or
-  (at your option) any later version.
-
-  Stockfish is distributed in the hope that it will be useful,
-  but WITHOUT ANY WARRANTY; without even the implied warranty of
-  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
-  GNU General Public License for more details.
-
-  You should have received a copy of the GNU General Public License
-  along with this program.  If not, see <http://www.gnu.org/licenses/>.
-*/
-
-//Definition of input features HalfKAv2_hm of NNUE evaluation function
-
-#ifndef NNUE_FEATURES_HALF_KA_V2_HM_H_INCLUDED
-#define NNUE_FEATURES_HALF_KA_V2_HM_H_INCLUDED
-
-#include <array>
-#include <initializer_list>
-#include <tuple>
-#include <utility>
-
-#include "../../bitboard.h"
-#include "../../misc.h"
-#include "../../types.h"
-#include "../nnue_common.h"
-
-namespace Stockfish {
-class Position;
-}
-
-namespace Stockfish::Eval::NNUE::Features {
-
-// Feature HalfKAv2_hm: Combination of the position of own king and the
-// position of pieces. Position mirrored such that king is always on d..e files.
-class HalfKAv2_hm {
-   public:
-    // Hash value embedded in the evaluation file
-    static constexpr u32 HashValue = 0x7f234cb8u;
-
-    // Number of features per plane
-    static constexpr IndexType PS_NB = 689;
-
-    // Number of attack buckets
-    static constexpr IndexType AttackBucketNB = 4;
-
-    // Number of feature dimensions
-    static constexpr IndexType Dimensions = 6 * AttackBucketNB * PS_NB;
-
-    static constexpr Bitboard ValidBB[PIECE_NB]{
-      0,                                                                                        // _
-      HalfBB[WHITE] | HalfBB[BLACK],                                                            // R
-      ((Rank0BB | Rank2BB) & (FileDBB | FileFBB)) | (Rank1BB & FileEBB),                        // A
-      HalfBB[WHITE] | HalfBB[BLACK],                                                            // C
-      PawnBB[WHITE],                                                                            // P
-      HalfBB[WHITE] | HalfBB[BLACK],                                                            // N
-      ((Rank0BB | Rank4BB) & (FileCBB | FileGBB)) | (Rank2BB & (FileABB | FileEBB | FileIBB)),  // B
-      HalfBB[WHITE] & Palace & ~FileFBB,                                                        // K
-      0,                                                                                        // _
-      HalfBB[WHITE] | HalfBB[BLACK],                                                            // r
-      ((Rank7BB | Rank9BB) & (FileDBB | FileFBB)) | (Rank8BB & FileEBB),                        // a
-      HalfBB[WHITE] | HalfBB[BLACK],                                                            // c
-      PawnBB[BLACK],                                                                            // p
-      HalfBB[WHITE] | HalfBB[BLACK],                                                            // n
-      ((Rank5BB | Rank9BB) & (FileCBB | FileGBB)) | (Rank7BB & (FileABB | FileEBB | FileIBB)),  // b
-      HalfBB[BLACK] & Palace,                                                                   // k
-    };
-
-    static constexpr std::array<Piece, 14> AllPieces{
-      W_ROOK, W_ADVISOR, W_CANNON, W_PAWN, W_KNIGHT, W_BISHOP, W_KING,
-      B_ROOK, B_ADVISOR, B_CANNON, B_PAWN, B_KNIGHT, B_BISHOP, B_KING};
-
-    // Get king_index and mirror information
-    static constexpr auto KingBuckets = []() {
-#define M(s) ((1 << 3) | s)
-        // Stored as (mirror << 3 | bucket)
-        constexpr u8 KingBuckets[SQUARE_NB] = {
-          // clang-format off
-          0,  0,  0,  0,  1, M(0),  0,  0,  0,
-          0,  0,  0,  2,  3, M(2),  0,  0,  0,
-          0,  0,  0,  4,  5, M(4),  0,  0,  0,
-          0,  0,  0,  0,  0,   0 ,  0,  0,  0,
-          0,  0,  0,  0,  0,   0 ,  0,  0,  0,
-          0,  0,  0,  0,  0,   0 ,  0,  0,  0,
-          0,  0,  0,  0,  0,   0 ,  0,  0,  0,
-          0,  0,  0,  4,  5, M(4),  0,  0,  0,
-          0,  0,  0,  2,  3, M(2),  0,  0,  0,
-          0,  0,  0,  0,  1, M(0),  0,  0,  0,
-          // clang-format on
-        };
-#undef M
-        MultiArray<std::pair<int, bool>, SQUARE_NB, SQUARE_NB, 2> v{};
-        for (u8 ksq = SQ_A0; ksq <= SQ_I9; ++ksq)
-            for (u8 oksq = SQ_A0; oksq <= SQ_I9; ++oksq)
-                for (u8 midm = 0; midm <= 1; ++midm)
-                {
-                    u8   king_bucket_ = KingBuckets[ksq];
-                    int  king_bucket  = king_bucket_ & 0x7;
-                    int  oking_bucket = KingBuckets[oksq] & 0x7;
-                    bool mirror =
-                      (king_bucket_ >> 3)
-                      || ((king_bucket & 1)
-                          && ((KingBuckets[oksq] >> 3) || (bool(oking_bucket & 1) && midm)));
-                    v[ksq][oksq][midm].first  = king_bucket;
-                    v[ksq][oksq][midm].second = mirror;
-                }
-        return v;
-    }();
-
-    // Square index mapping based on condition (Mirror, Rotate)
-    static constexpr auto IndexMap = []() {
-        MultiArray<u8, 2, 2, SQUARE_NB> v{};
-        for (u8 m = 0; m < 2; ++m)
-            for (u8 r = 0; r < 2; ++r)
-                for (u8 s = 0; s < SQUARE_NB; ++s)
-                {
-                    u8 ss      = s;
-                    ss         = m ? u8(flip_file(Square(ss))) : ss;
-                    ss         = r ? u8(flip_rank(Square(ss))) : ss;
-                    v[m][r][s] = ss;
-                }
-        return v;
-    }();
-
-    /* 64 bit encoding related to mid mirror, which is divided into two parts, piece counts and squares except for king
-    *
-    *  Encoding representations:
-    *    Middle king   : | 1 bit | -> Active when king in FILE_E
-    *    Piece types   : |advisor|bishop| pawn |knight|cannon| rook |
-    *    Piece counts  : | 3 bits|3 bits|4 bits|3 bits|3 bits|3 bits| -> 19 bits
-    *    Guarding bit  : | 1 bit | -> Set to one to prevent overflow from piece squares part into piece counts part
-    *    Piece squares : | 7 bits|7 bits|8 bits|7 bits|7 bits|7 bits| -> 43 bits
-    *
-    *  Piece counts for the left flank (i.e. FILE_A to FILE_D) of the board are 1, for the right flank (i.e. FILE_F to
-    *  FILE_I) are -1, mirroring that of the left flank but with a negative sign, and for the center is 0.
-    *
-    *  Piece squares for the left flank of the board are positive, counting from 0 to 39, for the right flank are
-    *  negative, counting from -39 to 0, mirroring that of the left flank but with a negative sign, and for the center
-    *  is 0. For black pieces, the encoding is vertically flipped.
-    *
-    *  Encoding for piece at the left flank of the board is positive, for example, encoding for a single piece 'rook'
-    *  at square 'A3' (assuming A3 is 33) is:
-    *    Middle king   : | 0|
-    *    Piece counts  : | 0| 0| 0| 0| 0| 1|
-    *    Guarding bits : | 0|
-    *    Piece squares : | 0| 0| 0| 0| 0|33|
-    *
-    *  Encoding for piece at the right flank of the board is getting negated, which means a negative sign is added to
-    *  the final encoding of that piece, for example, the encoding of the same piece on square 'I3' (assuming I3 is -33)
-    *  is:
-    *    -(Middle king   : | 0|
-    *      Piece counts  : | 0| 0| 0| 0| 0| 1|
-    *      Guarding bits : | 0|
-    *      Piece squares : | 0| 0| 0| 0| 0|33|)
-    *
-    *  Encoding for piece at FILE_E of the board is all zero, for example, the encoding of some piece on square 'E3'
-    *  is:
-    *    Middle king   : | 0| (| 1| if the piece is king)
-    *    Piece counts  : | 0| 0| 0| 0| 0| 0|
-    *    Guarding bits : | 0|
-    *    Piece squares : | 0| 0| 0| 0| 0| 0|
-    *
-    *  The overall encoding of a balanced position is (with the concept of complement numbers being used):
-    *    Middle king   : | 1|
-    *    Piece counts  : | 2| 2| 5| 2| 2| 2|
-    *    Guarding bits : | 1|
-    *    Piece squares : |39|39|76|39|39|39|
-    *  Where 39 can account for subtraction of 0 - 39 for non-pawn pieces and 76 can account for subtraction of two pawns
-    *  (0 + 1) - (38 + 39) at most in a balanced position.
-    *
-    *  Each piece placed will add its encoding to the overall representation, and removing a piece will do a subtraction.
-    *
-    *  Now we just need to test if the encoding of the board is smaller than balanced position to see if we need mirroring:
-    *    If the piece count is imbalanced for both flanks, the result will be fully decided by the first part of the
-    *    encoding, regardless of the second part and overflows.
-    *    If the piece count is balanced, the first part of the encoding must be the same, and the result will be decided
-    *    by the second part, and all overflows of the second part will be automatically resolved at this time.
-    */
-    static constexpr auto MidMirrorEncoding = [] {
-        MultiArray<u64, PIECE_NB, SQUARE_NB> encodings{};
-        constexpr u8                         shifts[8][2]{{0, 0},   {44, 0},  {60, 36}, {47, 7},
-                                                          {53, 21}, {50, 14}, {57, 29}, {0, 0}};
-        for (const auto& c : {WHITE, BLACK})
-            for (u8 pt = ROOK; pt <= KING; ++pt)
-                for (u8 r = RANK_0; r < RANK_NB; ++r)
-                    for (u8 f = FILE_A; f < FILE_NB; ++f)
-                    {
-                        u64 encoding = 0;
-                        if (f != FILE_E && pt != KING)
-                        {
-                            u8 r_                = c == WHITE ? r : RANK_9 - r;
-                            u8 f_                = f < FILE_E ? f : FILE_I - f;
-                            const auto& [s1, s2] = shifts[pt];
-                            encoding =
-                              (1ULL << s1) | ((u64(File::FILE_D - f_) * 10 + u64(r_)) << s2);
-                            encoding = f < FILE_E ? encoding : u64(-i64(encoding));
-                        }
-                        else if (f != FILE_E && pt == KING)
-                            encoding = 1ULL << 63;
-                        u8 p             = static_cast<u8>(make_piece(c, PieceType(pt)));
-                        u8 sq            = static_cast<u8>(make_square(File(f), Rank(r)));
-                        encodings[p][sq] = encoding;
-                    }
-        return encodings;
-    }();
-
-    static constexpr u64 BalanceEncoding{0xa4a92a74e989d3a7};
-
-    // Maximum number of simultaneously active features.
-    static constexpr IndexType MaxActiveDimensions = 32;
-    using IndexList                                = ValueList<u16, MaxActiveDimensions>;
-    using DiffType                                 = DirtyPiece;
-
-    // Returns whether the middle mirror is required.
-    static bool requires_mid_mirror(const Position& pos, Color c);
-
-    // Get attack bucket
-    static IndexType make_attack_bucket(const Position& pos, Color c);
-
-    // Get feature bucket
-    static std::tuple<int, bool, int> make_feature_bucket(Color perspective, const Position& pos);
-
-    // Get layer stack bucket
-    static IndexType make_layer_stack_bucket(const Position& pos);
-
-    // Index of a feature for a given king position and another piece on some square
-    static IndexType make_index(Color perspective, Square s, Piece pc, int bucket, bool mirror);
-
-    // Get a list of indices for recently changed features
-    static void append_changed_indices(Color           perspective,
-                                       int             bucket,
-                                       bool            mirror,
-                                       const DiffType& diff,
-                                       IndexList&      removed,
-                                       IndexList&      added);
-
-    // Returns whether the change stored in this DirtyPiece means
-    // that a full accumulator refresh is required.
-    static bool requires_refresh(const DiffType& diff, Color perspective);
-};
-
-}  // namespace Stockfish::Eval::NNUE::Features
-
-#endif  // #ifndef NNUE_FEATURES_HALF_KA_V2_HM_H_INCLUDED
diff --git a/src/nnue/layers/affine_transform.h b/src/nnue/layers/affine_transform.h
index c8a1c01b..e39b76c3 100644
--- a/src/nnue/layers/affine_transform.h
+++ b/src/nnue/layers/affine_transform.h
@@ -152,7 +152,7 @@ class AffineTransform {
     static constexpr IndexType get_weight_index_scrambled(IndexType i) {
         IndexType inputIndex = i % PaddedInputDimensions;
 
-#if defined(USE_PAIR_ACTIVATIONS) || defined(USE_LASX)
+#if defined(USE_LASX)
         // At load time, pre-permute the weights to match the per-128-bit-lane interleaving that
         // the previous layer produces, either via SqrClippedReLU::propagate_pair() or via the
         // separate SqrClippedReLU/ClippedReLU propagate() calls, so no shuffle is needed at runtime.
diff --git a/src/nnue/layers/affine_transform_sparse_input.h b/src/nnue/layers/affine_transform_sparse_input.h
deleted file mode 100644
index 0af07ba4..00000000
--- a/src/nnue/layers/affine_transform_sparse_input.h
+++ /dev/null
@@ -1,445 +0,0 @@
-/*
-  Stockfish, a UCI chess playing engine derived from Glaurung 2.1
-  Copyright (C) 2004-2026 The Stockfish developers (see AUTHORS file)
-
-  Stockfish is free software: you can redistribute it and/or modify
-  it under the terms of the GNU General Public License as published by
-  the Free Software Foundation, either version 3 of the License, or
-  (at your option) any later version.
-
-  Stockfish is distributed in the hope that it will be useful,
-  but WITHOUT ANY WARRANTY; without even the implied warranty of
-  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
-  GNU General Public License for more details.
-
-  You should have received a copy of the GNU General Public License
-  along with this program.  If not, see <http://www.gnu.org/licenses/>.
-*/
-
-// Definition of layer AffineTransformSparseInput of NNUE evaluation function
-
-#ifndef NNUE_LAYERS_AFFINE_TRANSFORM_SPARSE_INPUT_H_INCLUDED
-#define NNUE_LAYERS_AFFINE_TRANSFORM_SPARSE_INPUT_H_INCLUDED
-
-#include <algorithm>
-#include <cstddef>
-#include <cstdint>
-#include <cstring>
-#include <iostream>
-
-#include "../../bitboard.h"
-#include "../../memory.h"
-#include "../simd.h"
-#include "../nnue_common.h"
-#include "../nnz_helper.h"
-
-/*
-  This file contains the definition for a fully connected layer (aka affine transform) with block sparse input.
-*/
-
-namespace Stockfish::Eval::NNUE::Layers {
-
-// Sparse input implementation
-template<IndexType InDims, IndexType OutDims>
-class AffineTransformSparseInput {
-   public:
-    // Input/output type
-    using InputType  = u8;
-    using OutputType = i32;
-
-    // Number of input/output dimensions
-    static constexpr IndexType InputDimensions  = InDims;
-    static constexpr IndexType OutputDimensions = OutDims;
-
-    static_assert(OutputDimensions % 16 == 0,
-                  "Only implemented for OutputDimensions divisible by 16.");
-
-    static constexpr IndexType PaddedInputDimensions =
-      ceil_to_multiple<IndexType>(InputDimensions, MaxSimdWidth);
-    static constexpr IndexType PaddedOutputDimensions =
-      ceil_to_multiple<IndexType>(OutputDimensions, MaxSimdWidth);
-
-#if (defined(USE_SSSE3) || defined(USE_LSX) || defined(USE_LASX) || (USE_NEON >= 8))
-    static constexpr IndexType ChunkSize = 4;
-#else
-    static constexpr IndexType ChunkSize = 1;
-#endif
-
-    using OutputBuffer = OutputType[PaddedOutputDimensions];
-
-    // Hash value embedded in the evaluation file
-    static constexpr u32 get_hash_value(u32 prevHash) {
-        u32 hashValue = 0xCC03DAE4u;
-        hashValue += OutputDimensions;
-        hashValue ^= prevHash >> 1;
-        hashValue ^= prevHash << 31;
-        return hashValue;
-    }
-
-    static constexpr IndexType get_weight_index_scrambled(IndexType i) {
-        return (i / ChunkSize) % (PaddedInputDimensions / ChunkSize) * OutputDimensions * ChunkSize
-             + i / PaddedInputDimensions * ChunkSize + i % ChunkSize;
-    }
-
-    static constexpr IndexType get_weight_index(IndexType i) {
-#if (defined(USE_SSSE3) || defined(USE_LSX) || defined(USE_LASX) || (USE_NEON >= 8) \
-     || defined(USE_RVV))
-        return get_weight_index_scrambled(i);
-#else
-        return i;
-#endif
-    }
-
-    // Read network parameters
-    bool read_parameters(std::istream& stream) {
-        read_little_endian<BiasType>(stream, biases, OutputDimensions);
-        for (IndexType i = 0; i < OutputDimensions * PaddedInputDimensions; ++i)
-            weights[get_weight_index(i)] = read_little_endian<WeightType>(stream);
-
-        return !stream.fail();
-    }
-
-    // Write network parameters
-    bool write_parameters(std::ostream& stream) const {
-        write_little_endian<BiasType>(stream, biases, OutputDimensions);
-
-        for (IndexType i = 0; i < OutputDimensions * PaddedInputDimensions; ++i)
-            write_little_endian<WeightType>(stream, weights[get_weight_index(i)]);
-
-        return !stream.fail();
-    }
-
-    usize get_content_hash() const {
-        usize h = 0;
-        hash_combine(h, get_raw_data_hash(biases));
-        hash_combine(h, get_raw_data_hash(weights));
-        hash_combine(h, get_hash_value(0));
-        return h;
-    }
-
-    // Forward propagation
-    void propagate(const InputType*                        input,
-                   OutputType*                             output,
-                   [[maybe_unused]] const NNZInfo<InDims>& nnzInfo) const {
-
-#if (defined(USE_SSSE3) || defined(USE_LSX) || defined(USE_LASX) || (USE_NEON >= 8))
-    #if defined(USE_AVX512)
-        using invec_t  = __m512i;
-        using outvec_t = __m512i;
-        #define vec_add_32 _mm512_add_epi32
-        #define vec_set_32 _mm512_set1_epi32
-        #define vec_add_dpbusd_32 SIMD::m512_add_dpbusd_epi32
-    #elif defined(USE_AVX2)
-        using invec_t  = __m256i;
-        using outvec_t = __m256i;
-        #define vec_add_32 _mm256_add_epi32
-        #define vec_set_32 _mm256_set1_epi32
-        #define vec_add_dpbusd_32 SIMD::m256_add_dpbusd_epi32
-    #elif defined(USE_SSSE3)
-        using invec_t  = __m128i;
-        using outvec_t = __m128i;
-        #define vec_set_32 _mm_set1_epi32
-        #define vec_add_dpbusd_32 SIMD::m128_add_dpbusd_epi32
-    #elif defined(USE_NEON_DOTPROD)
-        using invec_t  = int8x16_t;
-        using outvec_t = int32x4_t;
-        #define vec_set_32(a) vreinterpretq_s8_u32(vdupq_n_u32(a))
-        #define vec_add_dpbusd_32 SIMD::dotprod_m128_add_dpbusd_epi32
-    #elif defined(USE_NEON)
-        using invec_t  = int8x16_t;
-        using outvec_t = int32x4_t;
-        #define vec_set_32(a) vreinterpretq_s8_u32(vdupq_n_u32(a))
-        #define vec_add_dpbusd_32 SIMD::neon_m128_add_dpbusd_epi32
-    #elif defined(USE_LASX)
-        using invec_t  = __m256i;
-        using outvec_t = __m256i;
-        #define vec_add_32 __lasx_xvadd_w
-        #define vec_set_32 __lasx_xvreplgr2vr_w
-        #define vec_add_dpbusd_32 SIMD::lasx_m256_add_dpbusd_epi32
-    #elif defined(USE_LSX)
-        using invec_t  = __m128i;
-        using outvec_t = __m128i;
-        #define vec_add_32 __lsx_vadd_w
-        #define vec_set_32 __lsx_vreplgr2vr_w
-        #define vec_add_dpbusd_32 SIMD::lsx_m128_add_dpbusd_epi32
-    #endif
-    #if defined(USE_LASX)
-        #define vec_load_32(a) __lasx_xvldrepl_w(reinterpret_cast<const void*>(a), 0)
-    #elif defined(USE_LSX)
-        #define vec_load_32(a) __lsx_vldrepl_w(reinterpret_cast<const void*>(a), 0)
-    #else
-        #define vec_load_32(a) vec_set_32(load_as<i32>(a))
-    #endif
-        constexpr IndexType OutputSimdWidth = sizeof(outvec_t) / sizeof(OutputType);
-        constexpr IndexType NumAccums       = OutputDimensions / OutputSimdWidth;
-        // If we're using high-latency dot product instructions, split the accumulators
-        // into separate dependency chains and merge at the end
-        constexpr IndexType NumRegs =
-    #if (defined(USE_VNNI) && defined(USE_AVX512)) || defined(USE_NEON_DOTPROD)
-          3 * NumAccums;
-    #elif defined(USE_AVXVNNI)
-          2 * NumAccums;
-    #else
-          NumAccums;
-    #endif
-
-        const outvec_t* biasvec = reinterpret_cast<const outvec_t*>(biases);
-        outvec_t        acc[NumRegs];
-        for (IndexType k = 0; k < NumAccums; ++k)
-            acc[k] = biasvec[k];
-
-    #if defined(USE_AVXVNNI)
-        for (IndexType k = NumAccums; k < NumRegs; ++k)
-            acc[k] = vec_set_32(0);
-    #elif defined(USE_NEON_DOTPROD)
-        for (IndexType k = NumAccums; k < NumRegs; ++k)
-            acc[k] = vdupq_n_s32(0);
-    #endif
-
-        // convince GCC to not do weird pointer arithmetic in the following loops
-        const i8* weights_cp = weights;
-
-    #if defined(USE_AVX512)
-        const auto* start = nnzInfo.nnz;
-        const auto* end   = nnzInfo.nnz + nnzInfo.count;
-
-        for (IndexType k = NumAccums; k < NumRegs; ++k)
-            acc[k] = vec_zero();
-        #if defined(USE_VNNI)
-        while (start < end - 2)
-        {
-            const isize   i0  = *start++;
-            const isize   i1  = *start++;
-            const isize   i2  = *start++;
-            const invec_t in0 = vec_load_32(input + i0 * sizeof(i32));
-            const invec_t in1 = vec_load_32(input + i1 * sizeof(i32));
-            const invec_t in2 = vec_load_32(input + i2 * sizeof(i32));
-            const auto    col0 =
-              reinterpret_cast<const invec_t*>(&weights_cp[i0 * OutputDimensions * ChunkSize]);
-            const auto col1 =
-              reinterpret_cast<const invec_t*>(&weights_cp[i1 * OutputDimensions * ChunkSize]);
-            const auto col2 =
-              reinterpret_cast<const invec_t*>(&weights_cp[i2 * OutputDimensions * ChunkSize]);
-            for (IndexType k = 0; k < NumAccums; ++k)
-            {
-                vec_add_dpbusd_32(acc[k], in0, col0[k]);
-                vec_add_dpbusd_32(acc[k + NumAccums], in1, col1[k]);
-                vec_add_dpbusd_32(acc[k + 2 * NumAccums], in2, col2[k]);
-            }
-        }
-
-        for (IndexType k = 0; k < NumAccums; ++k)
-            acc[k] = vec_add_32(vec_add_32(acc[k], acc[k + NumAccums]), acc[k + 2 * NumAccums]);
-        #endif
-
-        while (start < end)
-        {
-            const isize   i  = *start++;
-            const invec_t in = vec_load_32(input + i * sizeof(i32));
-            const auto    col =
-              reinterpret_cast<const invec_t*>(&weights_cp[i * OutputDimensions * ChunkSize]);
-            for (IndexType k = 0; k < NumAccums; ++k)
-                vec_add_dpbusd_32(acc[k], in, col[k]);
-        }
-    #else
-        static_assert(InputDimensions % 256 == 0);
-
-        for (IndexType k = 0; k < InputDimensions / 256; ++k)
-        {
-            u128  bits = load_as<u64>(nnzInfo.bitset + k * 8);
-            isize base = k * 64;
-
-            auto* base_addr    = input + base * sizeof(i32);
-            auto* weights_base = &weights_cp[base * OutputDimensions * ChunkSize];
-
-        #if defined(USE_NEON_DOTPROD) && defined(__GNUC__) && !defined(__clang__)
-            // GCC 15 pessimizes the following code on ARM64 by eliding the intermediate
-            // computation of key pointers (base_addr, weights_base, col, input_addr), leading
-            // to a lot of redundant indexing arithmetic in the while (bits) loop. The
-            // optimization barriers force these pointers to be calculated and used.
-            #if __GNUC__ >= 15
-                #define FIX_GCC15_MISOPTIMIZATION
-            #endif
-        #endif
-
-        #ifdef FIX_GCC15_MISOPTIMIZATION
-            asm("" : "+r"(base_addr), "+r"(weights_base));  // opt barrier
-        #endif
-
-        #if defined(USE_AVXVNNI)
-            while (bits)
-            {
-                const isize   i0   = pop_lsb(bits);
-                const invec_t in0  = vec_load_32(base_addr + i0 * sizeof(i32));
-                const auto    col0 = reinterpret_cast<const invec_t*>(
-                  &weights_base[i0 * OutputDimensions * ChunkSize]);
-
-                if (!bits)
-                {
-                    for (IndexType l = 0; l < NumAccums; ++l)
-                        vec_add_dpbusd_32(acc[l], in0, col0[l]);
-                    break;
-                }
-
-                const isize   i1   = pop_lsb(bits);
-                const invec_t in1  = vec_load_32(base_addr + i1 * sizeof(i32));
-                const auto    col1 = reinterpret_cast<const invec_t*>(
-                  &weights_base[i1 * OutputDimensions * ChunkSize]);
-
-                for (IndexType l = 0; l < NumAccums; ++l)
-                {
-                    vec_add_dpbusd_32(acc[l], in0, col0[l]);
-                    vec_add_dpbusd_32(acc[l + NumAccums], in1, col1[l]);
-                }
-            }
-        #elif defined(USE_NEON_DOTPROD)
-            while (bits)
-            {
-                const isize i0 = pop_lsb(bits);
-                if (!bits)
-                {
-                    const invec_t in0  = vec_load_32(base_addr + i0 * sizeof(i32));
-                    const auto    col0 = reinterpret_cast<const invec_t*>(
-                      &weights_base[i0 * OutputDimensions * ChunkSize]);
-                    for (IndexType l = 0; l < NumAccums; ++l)
-                        vec_add_dpbusd_32(acc[l], in0, col0[l]);
-                    break;
-                }
-
-                const isize i1 = pop_lsb(bits);
-                if (!bits)
-                {
-                    const invec_t in0  = vec_load_32(base_addr + i0 * sizeof(i32));
-                    const invec_t in1  = vec_load_32(base_addr + i1 * sizeof(i32));
-                    const auto    col0 = reinterpret_cast<const invec_t*>(
-                      &weights_base[i0 * OutputDimensions * ChunkSize]);
-                    const auto col1 = reinterpret_cast<const invec_t*>(
-                      &weights_base[i1 * OutputDimensions * ChunkSize]);
-                    for (IndexType l = 0; l < NumAccums; ++l)
-                    {
-                        vec_add_dpbusd_32(acc[l], in0, col0[l]);
-                        vec_add_dpbusd_32(acc[l + NumAccums], in1, col1[l]);
-                    }
-                    break;
-                }
-
-                const isize   i2   = pop_lsb(bits);
-                const invec_t in0  = vec_load_32(base_addr + i0 * sizeof(i32));
-                const invec_t in1  = vec_load_32(base_addr + i1 * sizeof(i32));
-                const invec_t in2  = vec_load_32(base_addr + i2 * sizeof(i32));
-                const auto    col0 = reinterpret_cast<const invec_t*>(
-                  &weights_base[i0 * OutputDimensions * ChunkSize]);
-                const auto col1 = reinterpret_cast<const invec_t*>(
-                  &weights_base[i1 * OutputDimensions * ChunkSize]);
-                const auto col2 = reinterpret_cast<const invec_t*>(
-                  &weights_base[i2 * OutputDimensions * ChunkSize]);
-                for (IndexType l = 0; l < NumAccums; ++l)
-                {
-                    vec_add_dpbusd_32(acc[l], in0, col0[l]);
-                    vec_add_dpbusd_32(acc[l + NumAccums], in1, col1[l]);
-                    vec_add_dpbusd_32(acc[l + 2 * NumAccums], in2, col2[l]);
-                }
-            }
-        #else
-            while (bits)
-            {
-                isize       i          = pop_lsb(bits);
-                const auto* input_addr = base_addr + i * sizeof(i32);
-                auto        col =
-                  reinterpret_cast<const invec_t*>(&weights_base[i * OutputDimensions * ChunkSize]);
-
-            #ifdef FIX_GCC15_MISOPTIMIZATION
-                asm("" : "+r"(col), "+r"(input_addr));
-                #undef FIX_GCC15_MISOPTIMIZATION
-            #endif
-
-                const invec_t in = vec_load_32(input_addr);
-                for (IndexType l = 0; l < NumAccums; ++l)
-                    vec_add_dpbusd_32(acc[l], in, col[l]);
-            }
-        #endif
-        }
-
-        #if defined(USE_AVXVNNI)
-        for (IndexType l = 0; l < NumAccums; ++l)
-            acc[l] = vec_add_32(acc[l], acc[l + NumAccums]);
-        #elif defined(USE_NEON_DOTPROD)
-        for (IndexType l = 0; l < NumAccums; ++l)
-            acc[l] = vaddq_s32(vaddq_s32(acc[l], acc[l + NumAccums]), acc[l + 2 * NumAccums]);
-        #endif
-    #endif
-        outvec_t* outptr = reinterpret_cast<outvec_t*>(output);
-        for (IndexType k = 0; k < NumAccums; ++k)
-            outptr[k] = acc[k];
-
-    #undef vec_set_32
-    #undef vec_load_32
-    #undef vec_add_dpbusd_32
-    #ifdef vec_add_32
-        #undef vec_add_32
-    #endif
-#elif defined(USE_RVV)
-        // we don't support larger for now
-        static_assert(OutputDimensions <= 128 * 8 / 32);
-
-    #define RVV_SPARSE_PROPAGATE(m1, m2, m4) \
-        do \
-        { \
-            usize          vl  = OutputDimensions; \
-            vint32##m4##_t acc = __riscv_vle32_v_i32##m4(biases, vl); \
-            IndexType      i   = 0; \
-            for (; i + 2 <= nnzInfo.count; i += 2) \
-            { \
-                usize         idx0 = nnzInfo.nnz[i + 0]; \
-                usize         idx1 = nnzInfo.nnz[i + 1]; \
-                uint8_t       in0  = input[idx0]; \
-                uint8_t       in1  = input[idx1]; \
-                vint8##m1##_t w0   = __riscv_vle8_v_i8##m1(&weights[idx0 * OutputDimensions], vl); \
-                vint8##m1##_t w1   = __riscv_vle8_v_i8##m1(&weights[idx1 * OutputDimensions], vl); \
-                /* input is in [0:127], weights is in [-128:127], \
-                 * so it's safe to accumulate into 16-bit twice */ \
-                vint16##m2##_t prod = __riscv_vwmulsu(w0, in0, vl); \
-                prod                = __riscv_vwmaccus(prod, in1, w1, vl); \
-                acc                 = __riscv_vwadd_wv(acc, prod, vl); \
-            } \
-            if (i < nnzInfo.count) \
-            { \
-                usize          idx  = nnzInfo.nnz[i]; \
-                uint8_t        in   = input[idx]; \
-                vint8##m1##_t  w    = __riscv_vle8_v_i8##m1(&weights[idx * OutputDimensions], vl); \
-                vint16##m2##_t prod = __riscv_vwmulsu(w, in, vl); \
-                acc                 = __riscv_vwadd_wv(acc, prod, vl); \
-            } \
-            __riscv_vse32(output, acc, vl); \
-        } while (0)
-
-        // Select LMUL
-        const usize VL1 = __riscv_vsetvlmax_e32m1();
-        if (VL1 >= OutputDimensions)
-            RVV_SPARSE_PROPAGATE(mf4, mf2, m1);
-        else if (VL1 * 2 >= OutputDimensions)
-            RVV_SPARSE_PROPAGATE(mf2, m1, m2);
-        else if (VL1 * 4 >= OutputDimensions)
-            RVV_SPARSE_PROPAGATE(m1, m2, m4);
-        else
-            RVV_SPARSE_PROPAGATE(m2, m4, m8);
-
-    #undef RVV_SPARSE_PROPAGATE
-#else
-        // Use dense implementation for the other architectures.
-        affine_transform_non_ssse3<InputDimensions, PaddedInputDimensions, OutputDimensions>(
-          output, weights, biases, input);
-#endif
-    }
-
-   private:
-    using BiasType   = OutputType;
-    using WeightType = i8;
-
-    alignas(CacheLineSize) BiasType biases[OutputDimensions];
-    alignas(CacheLineSize) WeightType weights[OutputDimensions * PaddedInputDimensions];
-};
-
-}  // namespace Stockfish::Eval::NNUE::Layers
-
-#endif  // #ifndef NNUE_LAYERS_AFFINE_TRANSFORM_SPARSE_INPUT_H_INCLUDED
diff --git a/src/nnue/layers/sqr_clipped_relu.h b/src/nnue/layers/sqr_clipped_relu.h
deleted file mode 100644
index 8a76c2b8..00000000
--- a/src/nnue/layers/sqr_clipped_relu.h
+++ /dev/null
@@ -1,247 +0,0 @@
-/*
-  Stockfish, a UCI chess playing engine derived from Glaurung 2.1
-  Copyright (C) 2004-2026 The Stockfish developers (see AUTHORS file)
-
-  Stockfish is free software: you can redistribute it and/or modify
-  it under the terms of the GNU General Public License as published by
-  the Free Software Foundation, either version 3 of the License, or
-  (at your option) any later version.
-
-  Stockfish is distributed in the hope that it will be useful,
-  but WITHOUT ANY WARRANTY; without even the implied warranty of
-  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
-  GNU General Public License for more details.
-
-  You should have received a copy of the GNU General Public License
-  along with this program.  If not, see <http://www.gnu.org/licenses/>.
-*/
-
-// Definition of layer ClippedReLU of NNUE evaluation function
-
-#ifndef NNUE_LAYERS_SQR_CLIPPED_RELU_H_INCLUDED
-#define NNUE_LAYERS_SQR_CLIPPED_RELU_H_INCLUDED
-
-#include <algorithm>
-#include <cstdint>
-#include <iosfwd>
-
-#include "../nnue_common.h"
-#include "../simd.h"
-
-namespace Stockfish::Eval::NNUE::Layers {
-
-// Clipped ReLU
-template<IndexType InDims, int WeightScaleBitsLocal = WeightScaleBits>
-class SqrClippedReLU {
-   public:
-    // Input/output type
-    using InputType  = i32;
-    using OutputType = u8;
-
-    // Number of input/output dimensions
-    static constexpr IndexType InputDimensions  = InDims;
-    static constexpr IndexType OutputDimensions = InputDimensions;
-    static constexpr IndexType PaddedOutputDimensions =
-      ceil_to_multiple<IndexType>(OutputDimensions, 32);
-
-    using OutputBuffer = OutputType[PaddedOutputDimensions];
-
-    // Hash value embedded in the evaluation file
-    static constexpr u32 get_hash_value(u32 prevHash) {
-        u32 hashValue = 0x538D24C7u;
-        hashValue += prevHash;
-        // TODO: consider including WeightScaleBitsLocal in the hash value.
-        // For now omitted on purpose because not written by trainer (yet)
-        return hashValue;
-    }
-
-    // Read network parameters
-    bool read_parameters(std::istream&) { return true; }
-
-    // Write network parameters
-    bool write_parameters(std::ostream&) const { return true; }
-
-    usize get_content_hash() const {
-        usize h = 0;
-        hash_combine(h, get_hash_value(0));
-        return h;
-    }
-
-#if defined(USE_PAIR_ACTIVATIONS)
-    // Produce the squared and linear clipped activations together, sharing the input loads and
-    // the initial signed 32-to-16-bit saturating narrowing. No shuffle is needed to fix up the
-    // pack lane order because the next layer's weights were already reverse pre-permuted to match
-    // by AffineTransform::get_weight_index_scrambled().
-    void propagate_pair(const InputType* input, OutputType* squared, OutputType* clipped) const {
-        static_assert(WeightScaleBitsLocal >= 5 && WeightScaleBitsLocal <= 8,
-                      "SqrClippedReLU only support WeightScaleBitsLocal between 5 and 8");
-        static_assert(InputDimensions % 32 == 0,
-                      "propagate_pair() needs a tail path if L2/L3 change to multiple of 16");
-
-        constexpr IndexType NumChunks       = InputDimensions / 32;
-        constexpr int       SimdShiftAmount = WeightScaleBitsLocal * 2 + 7 - 16;
-
-    #if defined(USE_AVX512)
-        const auto in      = reinterpret_cast<const __m512i*>(input);
-        auto       sqrOut  = reinterpret_cast<__m256i*>(squared);
-        auto       clipOut = reinterpret_cast<__m256i*>(clipped);
-
-        const __m512i zero = _mm512_setzero_si512();
-
-        for (IndexType i = 0; i < NumChunks; ++i)
-        {
-            const __m512i words = _mm512_packs_epi32(_mm512_load_si512(&in[i * 2 + 0]),
-                                                     _mm512_load_si512(&in[i * 2 + 1]));
-            const __m512i sqrWords =
-              _mm512_srli_epi16(_mm512_mulhi_epi16(words, words), SimdShiftAmount);
-            _mm256_store_si256(&sqrOut[i], _mm512_cvtsepi16_epi8(sqrWords));
-
-            const __m512i clipWords =
-              _mm512_srli_epi16(_mm512_max_epi16(words, zero), WeightScaleBitsLocal);
-            _mm256_store_si256(&clipOut[i], _mm512_cvtsepi16_epi8(clipWords));
-        }
-
-    #elif defined(USE_AVX2)
-        const auto in      = reinterpret_cast<const __m256i*>(input);
-        auto       sqrOut  = reinterpret_cast<__m256i*>(squared);
-        auto       clipOut = reinterpret_cast<__m256i*>(clipped);
-
-        const __m256i zero = _mm256_setzero_si256();
-
-        for (IndexType i = 0; i < NumChunks; ++i)
-        {
-            const __m256i words0 = _mm256_packs_epi32(_mm256_load_si256(&in[i * 4 + 0]),
-                                                      _mm256_load_si256(&in[i * 4 + 1]));
-            const __m256i words1 = _mm256_packs_epi32(_mm256_load_si256(&in[i * 4 + 2]),
-                                                      _mm256_load_si256(&in[i * 4 + 3]));
-
-            const __m256i sqr0 =
-              _mm256_srli_epi16(_mm256_mulhi_epi16(words0, words0), SimdShiftAmount);
-            const __m256i sqr1 =
-              _mm256_srli_epi16(_mm256_mulhi_epi16(words1, words1), SimdShiftAmount);
-            const __m256i sqrPacked = _mm256_packs_epi16(sqr0, sqr1);
-            _mm256_store_si256(&sqrOut[i], sqrPacked);
-
-            const __m256i clip0 =
-              _mm256_srli_epi16(_mm256_max_epi16(words0, zero), WeightScaleBitsLocal);
-            const __m256i clip1 =
-              _mm256_srli_epi16(_mm256_max_epi16(words1, zero), WeightScaleBitsLocal);
-            const __m256i clipPacked = _mm256_packs_epi16(clip0, clip1);
-            _mm256_store_si256(&clipOut[i], clipPacked);
-        }
-    #else
-        #error "propagate_pair() requires AVX2 or AVX512"
-    #endif
-    }
-#endif
-
-#if !defined(USE_PAIR_ACTIVATIONS)
-    // Forward propagation
-    void propagate(const InputType* input, OutputType* output) const {
-        static_assert(WeightScaleBitsLocal >= 5 && WeightScaleBitsLocal <= 8,
-                      "SqrClippedReLU only support WeightScaleBitsLocal between 5 and 8");
-        // After squaring we need to shift by WeightScaleBitsLocal * 2 + 7
-        // MulHi strips the lower 16 bits (i.e. shift by 16) so we need to shift out the remaining.
-        [[maybe_unused]] constexpr int SimdShiftAmount = WeightScaleBitsLocal * 2 + 7 - 16;
-
-    #if defined(USE_SSE2)
-        constexpr IndexType NumChunks = InputDimensions / 16;
-        const auto          in        = reinterpret_cast<const __m128i*>(input);
-        const auto          out       = reinterpret_cast<__m128i*>(output);
-        for (IndexType i = 0; i < NumChunks; ++i)
-        {
-            __m128i words0 =
-              _mm_packs_epi32(_mm_load_si128(&in[i * 4 + 0]), _mm_load_si128(&in[i * 4 + 1]));
-            __m128i words1 =
-              _mm_packs_epi32(_mm_load_si128(&in[i * 4 + 2]), _mm_load_si128(&in[i * 4 + 3]));
-
-            words0 = _mm_srli_epi16(_mm_mulhi_epi16(words0, words0), SimdShiftAmount);
-            words1 = _mm_srli_epi16(_mm_mulhi_epi16(words1, words1), SimdShiftAmount);
-
-            _mm_store_si128(&out[i], _mm_packs_epi16(words0, words1));
-        }
-        constexpr IndexType Start = NumChunks * 16;
-
-    #elif defined(USE_LASX)
-        constexpr IndexType NumChunks = InputDimensions / 32;
-        const auto          in        = reinterpret_cast<const __m256i*>(input);
-        const auto          out       = reinterpret_cast<__m256i*>(output);
-        for (IndexType i = 0; i < NumChunks; ++i)
-        {
-            const __m256i words0 = __lasx_xvssrani_h_w(in[i * 4 + 1], in[i * 4 + 0], 0);
-            const __m256i words1 = __lasx_xvssrani_h_w(in[i * 4 + 3], in[i * 4 + 2], 0);
-            const __m256i sqr0   = __lasx_xvmuh_h(words0, words0);
-            const __m256i sqr1   = __lasx_xvmuh_h(words1, words1);
-            const __m256i packed = __lasx_xvssrlni_b_h(sqr1, sqr0, SimdShiftAmount);
-            __lasx_xvst(packed, out + i, 0);
-        }
-        constexpr IndexType Start = NumChunks * 32;
-
-    #elif defined(USE_LSX)
-        constexpr IndexType NumChunks = InputDimensions / 16;
-        const auto          in        = reinterpret_cast<const __m128i*>(input);
-        const auto          out       = reinterpret_cast<__m128i*>(output);
-        for (IndexType i = 0; i < NumChunks; ++i)
-        {
-            const __m128i words0 = __lsx_vssrani_h_w(in[i * 4 + 1], in[i * 4 + 0], 0);
-            const __m128i words1 = __lsx_vssrani_h_w(in[i * 4 + 3], in[i * 4 + 2], 0);
-            const __m128i sqr0   = __lsx_vmuh_h(words0, words0);
-            const __m128i sqr1   = __lsx_vmuh_h(words1, words1);
-            out[i]               = __lsx_vssrlni_b_h(sqr1, sqr0, SimdShiftAmount);
-        }
-        constexpr IndexType Start = NumChunks * 16;
-
-    #elif defined(USE_NEON)
-        constexpr IndexType NumChunks = InputDimensions / 16;
-        const auto          in        = reinterpret_cast<const int32x4_t*>(input);
-        const auto          out       = reinterpret_cast<int8x16_t*>(output);
-        for (IndexType i = 0; i < NumChunks; ++i)
-        {
-            const int16x8_t words0 =
-              vcombine_s16(vqmovn_s32(in[i * 4 + 0]), vqmovn_s32(in[i * 4 + 1]));
-            const int16x8_t words1 =
-              vcombine_s16(vqmovn_s32(in[i * 4 + 2]), vqmovn_s32(in[i * 4 + 3]));
-            // Neon needs to shift by one more since the used simd instruction does
-            // `Saturating Doubling Multiply High` (doubling before shift by 16).
-            const int16x8_t r0 = vshrq_n_s16(vqdmulhq_s16(words0, words0), SimdShiftAmount + 1);
-            const int16x8_t r1 = vshrq_n_s16(vqdmulhq_s16(words1, words1), SimdShiftAmount + 1);
-
-            out[i] = vcombine_s8(vqmovn_s16(r0), vqmovn_s16(r1));
-        }
-        constexpr IndexType Start = NumChunks * 16;
-
-    #elif defined(USE_RVV)
-
-        for (usize j = 0; j < InputDimensions;)
-        {
-            usize      vl = __riscv_vsetvl_e32m4(InputDimensions - j);
-            vint32m4_t in = __riscv_vle32_v_i32m4(&input[j], vl);
-
-            vint16m2_t words   = __riscv_vnclip_wx_i16m2(in, 0, __RISCV_VXRM_RDN, vl);
-            vint16m2_t sqr     = __riscv_vmulh_vv_i16m2(words, words, vl);
-            vint8m1_t narrowed = __riscv_vnclip_wx_i8m1(sqr, SimdShiftAmount, __RISCV_VXRM_RDN, vl);
-
-            __riscv_vse8_v_u8m1(&output[j], __riscv_vreinterpret_v_i8m1_u8m1(narrowed), vl);
-            j += vl;
-        }
-        constexpr IndexType Start = InputDimensions;
-
-    #else
-        constexpr IndexType Start = 0;
-    #endif
-
-        for (IndexType i = Start; i < InputDimensions; ++i)
-        {
-            output[i] = static_cast<OutputType>(
-              // Really should be /127 but we need to make it fast so we right-shift
-              // by an extra 7 bits instead. Needs to be accounted for in the trainer.
-              std::min(127ll,
-                       ((long long) (input[i]) * input[i]) >> (2 * WeightScaleBitsLocal + 7)));
-        }
-    }
-#endif
-};
-
-}  // namespace Stockfish::Eval::NNUE::Layers
-
-#endif  // NNUE_LAYERS_SQR_CLIPPED_RELU_H_INCLUDED
diff --git a/src/nnue/network.cpp b/src/nnue/network.cpp
index e8c90e2a..e8bd2e23 100644
--- a/src/nnue/network.cpp
+++ b/src/nnue/network.cpp
@@ -33,7 +33,6 @@
 #include "nnue_architecture.h"
 #include "nnue_common.h"
 #include "nnue_misc.h"
-#include "nnz_helper.h"
 
 namespace Stockfish::Eval::NNUE {
 
@@ -119,13 +118,13 @@ NetworkOutput Network::evaluate(const Position&    pos,
 
     ASSERT_ALIGNED(transformedFeatures, alignment);
 
-    NNZInfo<L1> nnzInfo;
-
-    const int  bucket     = PSQFeatureSet::make_layer_stack_bucket(pos);
+    const int  bucket     = PSQFeatureSet::make_layer_stack_bucket(pos.count<ALL_PIECES>());
     const auto psqt       = featureTransformer.transform(pos, accumulatorStack, cache,
-                                                         transformedFeatures, bucket, nnzInfo);
-    const auto positional = network[bucket].propagate(transformedFeatures, nnzInfo);
-    return {static_cast<Value>(psqt / OutputScale), static_cast<Value>(positional / OutputScale)};
+                                                         transformedFeatures, bucket);
+    const auto positional = network[bucket].propagate(transformedFeatures);
+
+    // Raw outputs, before division by OutputScale
+    return {static_cast<Value>(psqt), static_cast<Value>(positional)};
 }
 
 
@@ -146,9 +145,9 @@ void Network::verify(const std::function<void(std::string_view)>& f,
             std::string msg3 = "The UCI option EvalFile might need to specify the full path, "
                                "including the directory name, to the network file.";
             std::string msg4 =
-              "The default net can be downloaded from: "
-              "https://github.com/official-pikafish/Networks/releases/download/master-net/"
-              + std::string(evalFile.defaultName);
+              "This engine uses the Fairy-Stockfish xiangqi network "
+              + std::string(evalFile.defaultName)
+              + " (https://github.com/fairy-stockfish/Fairy-Stockfish-NNUE).";
             std::string msg5 = "The engine will be terminated now.";
 
             std::string msg = "ERROR: " + msg1 + '\n' + "ERROR: " + msg2 + '\n' + "ERROR: " + msg3
@@ -184,13 +183,12 @@ NnueEvalTrace Network::trace_evaluate(const Position&    pos,
     ASSERT_ALIGNED(transformedFeatures, alignment);
 
     NnueEvalTrace t{};
-    t.correctBucket = PSQFeatureSet::make_layer_stack_bucket(pos);
+    t.correctBucket = PSQFeatureSet::make_layer_stack_bucket(pos.count<ALL_PIECES>());
     for (IndexType bucket = 0; bucket < LayerStacks; ++bucket)
     {
-        NNZInfo<L1> nnzInfo;
-        const auto materialist = featureTransformer.transform(pos, accumulatorStack, cache,
-                                                              transformedFeatures, bucket, nnzInfo);
-        const auto positional  = network[bucket].propagate(transformedFeatures, nnzInfo);
+        const auto materialist =
+          featureTransformer.transform(pos, accumulatorStack, cache, transformedFeatures, bucket);
+        const auto positional = network[bucket].propagate(transformedFeatures);
 
         t.psqt[bucket]       = static_cast<Value>(materialist / OutputScale);
         t.positional[bucket] = static_cast<Value>(positional / OutputScale);
@@ -200,9 +198,34 @@ NnueEvalTrace Network::trace_evaluate(const Position&    pos,
 }
 
 
+// Network files are read plain (as distributed by Fairy-Stockfish) or, unless
+// NO_ZSTD is defined, zstd-compressed.
+static bool is_zstd_file(const fs::path& fpath) {
+    std::ifstream fin(fpath, std::ios::binary);
+    unsigned char magic[4] = {0, 0, 0, 0};
+    fin.read(reinterpret_cast<char*>(magic), 4);
+    return fin.gcount() == 4 && magic[0] == 0x28 && magic[1] == 0xB5 && magic[2] == 0x2F
+        && magic[3] == 0xFD;
+}
+
 void Network::load_external(const fs::path& dir, const fs::path& evalfilePath, EvalFile& evalFile) {
-    std::stringstream stream(read_compressed_nnue(dir / evalfilePath));
-    auto              description = load(stream);
+    const fs::path               fpath = dir / evalfilePath;
+    std::optional<std::string>   description;
+
+    if (is_zstd_file(fpath))
+    {
+#ifndef NO_ZSTD
+        std::stringstream stream(read_compressed_nnue(fpath));
+        description = load(stream);
+#endif
+    }
+    else
+    {
+        // Read directly from the file, without an intermediate copy
+        std::ifstream stream(fpath, std::ios::binary);
+        if (stream)
+            description = load(stream);
+    }
 
     if (description.has_value())
     {
diff --git a/src/nnue/nnue_accumulator.cpp b/src/nnue/nnue_accumulator.cpp
index 8e7cd5e4..db86c725 100644
--- a/src/nnue/nnue_accumulator.cpp
+++ b/src/nnue/nnue_accumulator.cpp
@@ -16,6 +16,12 @@
   along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
 
+// Incremental accumulator updates for the Fairy-Stockfish xiangqi network.
+// The accumulator of a position is computed lazily: from the nearest computed
+// ancestor by forward incremental updates, or, after a move of the own king
+// (king bucket change), by a refresh through the Finny-table cache followed
+// by backward incremental updates down to the refresh boundary.
+
 #include "nnue_accumulator.h"
 
 #include <algorithm>
@@ -37,36 +43,181 @@ using namespace SIMD;
 
 namespace {
 
+constexpr IndexType HalfDims = L1;
+using IndexList              = PSQFeatureSet::IndexList;
+
+#ifdef VECTOR
+// Number of SIMD registers used per tile of the 16-bit accumulator
+constexpr int VecLanes = int(sizeof(vec_t) / sizeof(i16));
+constexpr int IdealRegs = int(HalfDims) / VecLanes;
+constexpr int NumRegs   = IdealRegs <= 16 ? IdealRegs : 16;
+static_assert(NumRegs <= NumRegistersSIMD || NumRegs <= 16);
+constexpr IndexType TileHeight = IndexType(NumRegs * VecLanes);
+static_assert(HalfDims % TileHeight == 0);
+#endif
+
+// to = from - sum(weights[removed]) + sum(weights[added])
+void apply_lists(const FeatureTransformer& ft,
+                 const i16*                from,
+                 i16*                      to,
+                 const i32*                fromPsqt,
+                 i32*                      toPsqt,
+                 const IndexList&          removed,
+                 const IndexList&          added) {
+#ifdef VECTOR
+    for (IndexType j = 0; j < HalfDims; j += TileHeight)
+    {
+        vec_t       acc[NumRegs];
+        const auto* src = reinterpret_cast<const vec_t*>(from + j);
+        for (int k = 0; k < NumRegs; ++k)
+            acc[k] = vec_load(&src[k]);
+
+        for (int i = 0; i < removed.ssize(); ++i)
+        {
+            const auto* col = reinterpret_cast<const vec_t*>(&ft.weights[removed[i] * HalfDims + j]);
+            for (int k = 0; k < NumRegs; ++k)
+                acc[k] = vec_sub_16(acc[k], vec_load(&col[k]));
+        }
+        for (int i = 0; i < added.ssize(); ++i)
+        {
+            const auto* col = reinterpret_cast<const vec_t*>(&ft.weights[added[i] * HalfDims + j]);
+            for (int k = 0; k < NumRegs; ++k)
+                acc[k] = vec_add_16(acc[k], vec_load(&col[k]));
+        }
+
+        auto* dst = reinterpret_cast<vec_t*>(to + j);
+        for (int k = 0; k < NumRegs; ++k)
+            vec_store(&dst[k], acc[k]);
+    }
+#else
+    if (from != to)
+        std::memcpy(to, from, HalfDims * sizeof(i16));
+    for (int i = 0; i < removed.ssize(); ++i)
+    {
+        const i16* col = &ft.weights[removed[i] * HalfDims];
+        for (IndexType j = 0; j < HalfDims; ++j)
+            to[j] = i16(to[j] - col[j]);
+    }
+    for (int i = 0; i < added.ssize(); ++i)
+    {
+        const i16* col = &ft.weights[added[i] * HalfDims];
+        for (IndexType j = 0; j < HalfDims; ++j)
+            to[j] = i16(to[j] + col[j]);
+    }
+#endif
+
+    i32 psqt[PSQTBuckets];
+    for (IndexType b = 0; b < PSQTBuckets; ++b)
+        psqt[b] = fromPsqt[b];
+    for (int i = 0; i < removed.ssize(); ++i)
+    {
+        const i32* w = &ft.psqtWeights[removed[i] * PSQTBuckets];
+        for (IndexType b = 0; b < PSQTBuckets; ++b)
+            psqt[b] -= w[b];
+    }
+    for (int i = 0; i < added.ssize(); ++i)
+    {
+        const i32* w = &ft.psqtWeights[added[i] * PSQTBuckets];
+        for (IndexType b = 0; b < PSQTBuckets; ++b)
+            psqt[b] += w[b];
+    }
+    for (IndexType b = 0; b < PSQTBuckets; ++b)
+        toPsqt[b] = psqt[b];
+}
+
+// Compute target from computed using the move stored in moveState.
+// Forward: target is the child of computed, moveState == target.
+// Backward: target is the parent of computed, moveState == computed.
 template<bool Forward>
-void update_accumulator_incremental(Color                     perspective,
-                                    const FeatureTransformer& featureTransformer,
-                                    const int                 bucket,
-                                    const bool                mirror,
-                                    AccumulatorState&         target_state,
-                                    const AccumulatorState&   computed);
-
-void update_accumulator_incremental_both(const FeatureTransformer& featureTransformer,
-                                         int                       white_bucket,
-                                         bool                      white_mirror,
-                                         int                       black_bucket,
-                                         bool                      black_mirror,
-                                         AccumulatorState&         target_state,
-                                         const AccumulatorState&   computed);
-
-void update_accumulator_refresh_cache(Color                     perspective,
-                                      const FeatureTransformer& featureTransformer,
-                                      const Position&           pos,
-                                      AccumulatorState&         accumulatorState,
-                                      AccumulatorCaches&        cache);
+void update_incremental(Color                     perspective,
+                        const FeatureTransformer& ft,
+                        IndexType                 kOffset,
+                        AccumulatorState&         target,
+                        const AccumulatorState&   computed) {
+    assert(computed.computed[perspective]);
+    assert(!target.computed[perspective]);
+
+    const DirtyPiece& dp = Forward ? target.dirtyPiece : computed.dirtyPiece;
+
+    IndexList removed, added;
+    PSQFeatureSet::append_changed_indices(perspective, kOffset, dp, removed, added);
+
+    if (Forward)
+        apply_lists(ft, computed.accumulation[perspective].data(),
+                    target.accumulation[perspective].data(),
+                    computed.psqtAccumulation[perspective].data(),
+                    target.psqtAccumulation[perspective].data(), removed, added);
+    else
+        apply_lists(ft, computed.accumulation[perspective].data(),
+                    target.accumulation[perspective].data(),
+                    computed.psqtAccumulation[perspective].data(),
+                    target.psqtAccumulation[perspective].data(), added, removed);
+
+    target.computed[perspective] = true;
+}
+
+// Refresh the accumulator of the current position through the cache entry of
+// its king bucket: only the squares that differ from the cached board are
+// updated.
+void update_refresh_cache(Color                     perspective,
+                          const FeatureTransformer& ft,
+                          const Position&           pos,
+                          AccumulatorState&         state,
+                          AccumulatorCaches&        cache) {
+
+    const Square    ksq     = pos.king_square(perspective);
+    const Square    oksq    = PSQFeatureSet::orient(perspective, ksq);
+    const IndexType kOffset = PSQFeatureSet::KingBucketOffset[oksq];
+    const int       bucket  = int(kOffset / PSQFeatureSet::PieceIndices);
+
+    auto&       entry = cache[bucket][perspective];
+    const auto& board = pos.piece_array();
+
+    // The cache entry can hold more changes than an IndexList, so apply the
+    // changes in chunks.
+    IndexList removed, added;
+    auto      flush = [&]() {
+        apply_lists(ft, entry.accumulation.data(), entry.accumulation.data(),
+                         entry.psqtAccumulation.data(), entry.psqtAccumulation.data(), removed, added);
+        removed = IndexList();
+        added   = IndexList();
+    };
+
+    for (int s = 0; s < int(SQUARE_NB); ++s)
+    {
+        const Piece oldPc = entry.pieces[s];
+        const Piece newPc = board[s];
+        if (oldPc == newPc)
+            continue;
+
+        if (removed.size() + 1 >= PSQFeatureSet::MaxActiveDimensions
+            || added.size() + 1 >= PSQFeatureSet::MaxActiveDimensions)
+            flush();
+
+        if (oldPc != NO_PIECE)
+            removed.push_back(PSQFeatureSet::make_index(perspective, Square(s), oldPc, kOffset));
+        if (newPc != NO_PIECE)
+            added.push_back(PSQFeatureSet::make_index(perspective, Square(s), newPc, kOffset));
+        entry.pieces[s] = newPc;
+    }
+    if (removed.size() || added.size())
+        flush();
+
+    std::memcpy(state.accumulation[perspective].data(), entry.accumulation.data(),
+                sizeof(i16) * HalfDims);
+    std::memcpy(state.psqtAccumulation[perspective].data(), entry.psqtAccumulation.data(),
+                sizeof(i32) * PSQTBuckets);
+    state.computed[perspective] = true;
 }
 
+}  // namespace
+
 const AccumulatorState& AccumulatorStack::latest() const noexcept { return accumulators[size - 1]; }
 
 AccumulatorState& AccumulatorStack::mut_latest() noexcept { return accumulators[size - 1]; }
 
 void AccumulatorStack::reset() noexcept {
     accumulators[0].dirtyPiece = {};
-    new (&accumulators[0].dirtyThreats) DirtyThreats;
     accumulators[0].computed.fill(false);
     size = 1;
 }
@@ -75,7 +226,6 @@ Dirties& AccumulatorStack::push() noexcept {
     assert(size < MaxSize);
     auto& st = accumulators[size];
     st.computed.fill(false);
-    new (&st.dirtyThreats) DirtyThreats;
     size++;
     return st;
 }
@@ -87,34 +237,37 @@ void AccumulatorStack::pop() noexcept {
 
 void AccumulatorStack::evaluate(const Position&           pos,
                                 const FeatureTransformer& featureTransformer,
-                                // Silence spurious warning on GCC 10
-                                [[maybe_unused]] AccumulatorCaches& cache) noexcept {
-    const usize last_white = find_last_usable_accumulator(WHITE);
-    const usize last_black = find_last_usable_accumulator(BLACK);
-
-    if (accumulators[last_white].computed[WHITE] && accumulators[last_black].computed[BLACK])
-        forward_update_incremental_both(pos, featureTransformer, last_white, last_black);
-    else
-    {
-        evaluate_side(WHITE, pos, featureTransformer, cache, last_white);
-        evaluate_side(BLACK, pos, featureTransformer, cache, last_black);
-    }
+                                AccumulatorCaches&        cache) noexcept {
+    evaluate_side(WHITE, pos, featureTransformer, cache);
+    evaluate_side(BLACK, pos, featureTransformer, cache);
 }
 
 void AccumulatorStack::evaluate_side(Color                     perspective,
                                      const Position&           pos,
                                      const FeatureTransformer& featureTransformer,
-                                     AccumulatorCaches&        cache,
-                                     usize                     last_usable_accum) noexcept {
+                                     AccumulatorCaches&        cache) noexcept {
+
+    if (latest().computed[perspective])
+        return;
 
-    if (accumulators[last_usable_accum].computed[perspective])
-        forward_update_incremental(perspective, pos, featureTransformer, last_usable_accum);
+    const usize     last    = find_last_usable_accumulator(perspective);
+    const IndexType kOffset = PSQFeatureSet::king_offset(perspective, pos.king_square(perspective));
 
+    if (accumulators[last].computed[perspective])
+    {
+        for (usize next = last + 1; next < size; next++)
+            update_incremental<true>(perspective, featureTransformer, kOffset, accumulators[next],
+                                     accumulators[next - 1]);
+    }
     else
     {
-        update_accumulator_refresh_cache(perspective, featureTransformer, pos, mut_latest(), cache);
-        backward_update_incremental(perspective, pos, featureTransformer, last_usable_accum);
+        update_refresh_cache(perspective, featureTransformer, pos, mut_latest(), cache);
+        for (i64 next = i64(size) - 2; next >= i64(last); next--)
+            update_incremental<false>(perspective, featureTransformer, kOffset,
+                                      accumulators[next], accumulators[next + 1]);
     }
+
+    assert(latest().computed[perspective]);
 }
 
 // Find the earliest usable accumulator, this can either be a computed accumulator or the accumulator
@@ -126,8 +279,6 @@ usize AccumulatorStack::find_last_usable_accumulator(Color perspective) const no
         if (accumulators[curr_idx].computed[perspective])
             return curr_idx;
 
-        // Threat feature set refreshes require a king move across the center, i.e.,
-        // a subset of halfka refreshes
         if (PSQFeatureSet::requires_refresh(accumulators[curr_idx].dirtyPiece, perspective))
             return curr_idx;
     }
@@ -135,628 +286,4 @@ usize AccumulatorStack::find_last_usable_accumulator(Color perspective) const no
     return 0;
 }
 
-void AccumulatorStack::forward_update_incremental(Color                     perspective,
-                                                  const Position&           pos,
-                                                  const FeatureTransformer& featureTransformer,
-                                                  const usize               begin) noexcept {
-
-    assert(begin < accumulators.size());
-    assert(accumulators[begin].computed[perspective]);
-
-    auto [bucket, mirror, _] = PSQFeatureSet::make_feature_bucket(perspective, pos);
-
-    for (usize next = begin + 1; next < size; next++)
-        update_accumulator_incremental<true>(perspective, featureTransformer, bucket, mirror,
-                                             accumulators[next], accumulators[next - 1]);
-
-    assert(latest().computed[perspective]);
-}
-
-void AccumulatorStack::backward_update_incremental(Color                     perspective,
-                                                   const Position&           pos,
-                                                   const FeatureTransformer& featureTransformer,
-                                                   const usize               end) noexcept {
-
-    assert(end < accumulators.size());
-    assert(end < size);
-    assert(latest().computed[perspective]);
-
-    auto [bucket, mirror, _] = PSQFeatureSet::make_feature_bucket(perspective, pos);
-
-    for (i64 next = i64(size) - 2; next >= i64(end); next--)
-        update_accumulator_incremental<false>(perspective, featureTransformer, bucket, mirror,
-                                              accumulators[next], accumulators[next + 1]);
-
-    assert(accumulators[end].computed[perspective]);
-}
-
-void AccumulatorStack::forward_update_incremental_both(const Position&           pos,
-                                                       const FeatureTransformer& featureTransformer,
-                                                       usize                     white_begin,
-                                                       usize black_begin) noexcept {
-
-    assert(white_begin < size);
-    assert(black_begin < size);
-    assert(accumulators[white_begin].computed[WHITE]);
-    assert(accumulators[black_begin].computed[BLACK]);
-
-    auto [white_bucket, white_mirror, _w] = PSQFeatureSet::make_feature_bucket(WHITE, pos);
-    auto [black_bucket, black_mirror, _b] = PSQFeatureSet::make_feature_bucket(BLACK, pos);
-    const usize shared_begin              = std::max(white_begin, black_begin);
-
-    // Catch up the lagging perspective, then traverse the common suffix once.
-    for (usize next = white_begin + 1; next <= shared_begin; ++next)
-        update_accumulator_incremental<true>(WHITE, featureTransformer, white_bucket, white_mirror,
-                                             accumulators[next], accumulators[next - 1]);
-    for (usize next = black_begin + 1; next <= shared_begin; ++next)
-        update_accumulator_incremental<true>(BLACK, featureTransformer, black_bucket, black_mirror,
-                                             accumulators[next], accumulators[next - 1]);
-
-    for (usize next = shared_begin + 1; next < size; ++next)
-        update_accumulator_incremental_both(featureTransformer, white_bucket, white_mirror,
-                                            black_bucket, black_mirror, accumulators[next],
-                                            accumulators[next - 1]);
-
-    assert(latest().computed[WHITE]);
-    assert(latest().computed[BLACK]);
-}
-
-namespace {
-
-constexpr IndexType Dimensions = FeatureTransformer::OutputDimensions;
-
-#ifdef USE_RVV
-
-struct Tiling {
-    static constexpr int NumRegs     = 1;
-    static constexpr int NumPsqtRegs = 1;
-};
-
-using Tile     = vint16m8_t;
-using PsqtTile = vint32m1_t;
-
-sf_always_inline Tile load_tile(IndexType j, const i16* data) {
-    usize vl = __riscv_vsetvl_e16m8(Dimensions - j);
-    return __riscv_vle16_v_i16m8(data + j, vl);
-}
-
-sf_always_inline void store_tile(IndexType j, i16* dest, Tile acc) {
-    usize vl = __riscv_vsetvl_e16m8(Dimensions - j);
-    __riscv_vse16_v_i16m8(dest + j, acc, vl);
-}
-
-sf_always_inline PsqtTile load_psqt(IndexType j, const i32* data) {
-    usize vl = __riscv_vsetvl_e32m1(PSQTBuckets - j);
-    return __riscv_vle32_v_i32m1(data + j, vl);
-}
-
-sf_always_inline void store_psqt(IndexType j, i32* dest, PsqtTile psqt) {
-    usize vl = __riscv_vsetvl_e32m1(PSQTBuckets - j);
-    __riscv_vse32_v_i32m1(dest + j, psqt, vl);
-}
-
-sf_always_inline void increment_index(IndexType& j) { j += __riscv_vsetvl_e16m8(Dimensions - j); }
-
-sf_always_inline void increment_psqt_index(IndexType& j) {
-    j += __riscv_vsetvl_e32m1(PSQTBuckets - j);
-}
-
-template<int sign>
-sf_always_inline Tile apply(IndexType j, Tile acc, const i8* data) {
-    static_assert(sign == 1 || sign == -1);
-    usize     vl       = __riscv_vsetvl_e16m8(Dimensions - j);
-    vint8m4_t data_vec = __riscv_vle8_v_i8m4(data + j, vl);
-    if constexpr (sign == +1)
-        acc = __riscv_vwadd_wv_i16m8(acc, data_vec, vl);
-    else
-        acc = __riscv_vwsub_wv_i16m8(acc, data_vec, vl);
-    return acc;
-}
-
-template<int sign>
-sf_always_inline PsqtTile apply(IndexType j, PsqtTile acc, const i32* data) {
-    static_assert(sign == 1 || sign == -1);
-    usize      vl       = __riscv_vsetvl_e32m1(PSQTBuckets - j);
-    vint32m1_t data_vec = __riscv_vle32_v_i32m1(data + j, vl);
-    if constexpr (sign == +1)
-        acc = __riscv_vadd_vv_i32m1(acc, data_vec, vl);
-    else
-        acc = __riscv_vsub_vv_i32m1(acc, data_vec, vl);
-    return acc;
-}
-
-#else  // VECTOR or non VECTOR
-
-    #ifdef VECTOR
-
-using Tiling = SIMDTiling<Dimensions, Dimensions, PSQTBuckets>;
-
-    #else
-
-// Treat scalar impl as degenerate size-1 vector
-struct Tiling {
-    static constexpr int NumRegs        = 1;
-    static constexpr int NumPsqtRegs    = 1;
-    static constexpr int TileHeight     = 1;
-    static constexpr int PsqtTileHeight = 1;
-};
-
-using vec_t      = i16;
-using vec_i8_t   = i8;
-using psqt_vec_t = i32;
-
-        #define vec_add_16(a, b) ((a) + (b))
-        #define vec_sub_16(a, b) ((a) - (b))
-        #define vec_add_psqt_32(a, b) ((a) + (b))
-        #define vec_sub_psqt_32(a, b) ((a) - (b))
-        #define vec_convert_8_16(a) (i16(a))
-
-    #endif
-
-struct PsqtTile {
-    psqt_vec_t inner[Tiling::NumPsqtRegs];
-    auto&      operator[](int i) { return inner[i]; }
-};
-
-struct Tile {
-    vec_t inner[Tiling::NumRegs];
-    auto& operator[](int i) { return inner[i]; }
-};
-
-sf_always_inline Tile load_tile(IndexType j, const i16* data) {
-    Tile  acc;
-    auto* column = reinterpret_cast<const vec_t*>(&data[j]);
-    for (IndexType k = 0; k < Tiling::NumRegs; ++k)
-        acc[k] = column[k];
-    return acc;
-}
-
-sf_always_inline void store_tile(IndexType j, i16* dest, Tile acc) {
-    auto* column = reinterpret_cast<vec_t*>(&dest[j]);
-    for (IndexType k = 0; k < Tiling::NumRegs; ++k)
-        column[k] = acc[k];
-}
-
-sf_always_inline PsqtTile load_psqt(IndexType j, const i32* data) {
-    PsqtTile psqt;
-    auto*    column = reinterpret_cast<const psqt_vec_t*>(&data[j]);
-    for (IndexType k = 0; k < Tiling::NumPsqtRegs; ++k)
-        psqt[k] = column[k];
-    return psqt;
-}
-
-sf_always_inline void store_psqt(IndexType j, i32* dest, PsqtTile psqt) {
-    auto* column = reinterpret_cast<psqt_vec_t*>(&dest[j]);
-    for (IndexType k = 0; k < Tiling::NumPsqtRegs; ++k)
-        column[k] = psqt[k];
-}
-
-sf_always_inline void increment_index(IndexType& j) { j += Tiling::TileHeight; }
-
-sf_always_inline void increment_psqt_index(IndexType& j) { j += Tiling::PsqtTileHeight; }
-
-template<int sign>
-sf_always_inline Tile apply(IndexType j, Tile acc, const i8* data) {
-    static_assert(sign == 1 || sign == -1);
-    const auto* column = reinterpret_cast<const vec_i8_t*>(data + j);
-    #ifdef USE_NEON
-    for (IndexType k = 0; k < Tiling::NumRegs; k += 2)
-    {
-        if constexpr (sign == +1)
-        {
-            acc[k]     = vaddw_s8(acc[k], vget_low_s8(column[k / 2]));
-            acc[k + 1] = vaddw_high_s8(acc[k + 1], column[k / 2]);
-        }
-        else
-        {
-            acc[k]     = vsubw_s8(acc[k], vget_low_s8(column[k / 2]));
-            acc[k + 1] = vsubw_high_s8(acc[k + 1], column[k / 2]);
-        }
-    }
-    #elif defined(USE_LSX) && !defined(USE_LASX)
-    for (IndexType k = 0; k < Tiling::NumRegs; k += 2)
-    {
-        const __m128i weight = __lsx_vld(reinterpret_cast<const void*>(&column[k]), 0);
-        if constexpr (sign == +1)
-        {
-            acc[k]     = vec_add_16(acc[k], __lsx_vsllwil_h_b(weight, 0));
-            acc[k + 1] = vec_add_16(acc[k + 1], __lsx_vexth_h_b(weight));
-        }
-        else
-        {
-            acc[k]     = vec_sub_16(acc[k], __lsx_vsllwil_h_b(weight, 0));
-            acc[k + 1] = vec_sub_16(acc[k + 1], __lsx_vexth_h_b(weight));
-        }
-    }
-    #else
-    for (IndexType k = 0; k < Tiling::NumRegs; ++k)
-        if constexpr (sign == +1)
-            acc[k] = vec_add_16(acc[k], vec_convert_8_16(column[k]));
-        else
-            acc[k] = vec_sub_16(acc[k], vec_convert_8_16(column[k]));
-    #endif
-    return acc;
-}
-
-template<int sign>
-sf_always_inline PsqtTile apply(IndexType j, PsqtTile acc, const i32* data) {
-    static_assert(sign == 1 || sign == -1);
-    const auto* column = reinterpret_cast<const psqt_vec_t*>(data + j);
-    for (IndexType k = 0; k < Tiling::NumPsqtRegs; ++k)
-        if constexpr (sign == +1)
-            acc[k] = vec_add_psqt_32(acc[k], column[k]);
-        else
-            acc[k] = vec_sub_psqt_32(acc[k], column[k]);
-    return acc;
-}
-
-#endif
-
-template<int sign, bool Incremental = false>
-sf_always_inline Tile apply_psq_features(IndexType                       j,
-                                         Tile                            acc,
-                                         const PSQFeatureSet::IndexList& list,
-                                         const FeatureTransformer&       ft) {
-    static_assert(sign == 1 || sign == -1);
-    if constexpr (Incremental)
-    {
-        assert(list.size() == 1 || list.size() == 2);
-        acc = apply<sign>(j, acc, &ft.weights[list[0] * Dimensions]);
-        if (list.size() > 1)
-            acc = apply<sign>(j, acc, &ft.weights[list[1] * Dimensions]);
-        return acc;
-    }
-    for (int i = 0; i < list.ssize(); ++i)
-        acc = apply<sign>(j, acc, &ft.weights[list[i] * Dimensions]);
-    return acc;
-}
-
-template<int sign>
-sf_always_inline Tile apply_threat_features(IndexType                          j,
-                                            Tile                               acc,
-                                            const ThreatFeatureSet::IndexList& list,
-                                            const FeatureTransformer&          ft) {
-    static_assert(sign == 1 || sign == -1);
-    for (int i = 0; i < list.ssize(); ++i)
-        acc = apply<sign>(j, acc, &ft.threatWeights[list[i] * Dimensions]);
-    return acc;
-}
-
-template<int sign, typename IdxType, usize MaxLen>
-sf_always_inline PsqtTile apply_psqt(IndexType                         j,
-                                     PsqtTile                          acc,
-                                     const ValueList<IdxType, MaxLen>& list,
-                                     const PSQTWeightType*             weights) {
-    static_assert(sign == 1 || sign == -1);
-    for (int i = 0; i < list.ssize(); ++i)
-        acc = apply<sign>(j, acc, &weights[list[i] * PSQTBuckets]);
-    return acc;
-}
-
-void apply_combined(Color                              perspective,
-                    const FeatureTransformer&          featureTransformer,
-                    const AccumulatorState&            from,
-                    AccumulatorState&                  to,
-                    const PSQFeatureSet::IndexList&    psqAdded,
-                    const PSQFeatureSet::IndexList&    psqRemoved,
-                    const ThreatFeatureSet::IndexList& thrAdded,
-                    const ThreatFeatureSet::IndexList& thrRemoved) {
-
-    const auto& fromAcc = from.accumulation[perspective];
-    auto&       toAcc   = to.accumulation[perspective];
-
-    const auto& fromPsqtAcc = from.psqtAccumulation[perspective];
-    auto&       toPsqtAcc   = to.psqtAccumulation[perspective];
-
-    Tile     acc;
-    PsqtTile psqt;
-
-    for (IndexType j = 0; j < Dimensions; increment_index(j))
-    {
-        acc = load_tile(j, fromAcc.data());
-
-        acc = apply_psq_features<-1, true>(j, acc, psqRemoved, featureTransformer);
-        acc = apply_psq_features<+1, true>(j, acc, psqAdded, featureTransformer);
-
-        acc = apply_threat_features<-1>(j, acc, thrRemoved, featureTransformer);
-        acc = apply_threat_features<+1>(j, acc, thrAdded, featureTransformer);
-
-        store_tile(j, toAcc.data(), acc);
-    }
-
-    for (IndexType j = 0; j < PSQTBuckets; increment_psqt_index(j))
-    {
-        psqt = load_psqt(j, fromPsqtAcc.data());
-
-        psqt = apply_psqt<-1>(j, psqt, psqRemoved, featureTransformer.psqtWeights.data());
-        psqt = apply_psqt<+1>(j, psqt, psqAdded, featureTransformer.psqtWeights.data());
-
-        psqt = apply_psqt<-1>(j, psqt, thrRemoved, featureTransformer.threatPsqtWeights.data());
-        psqt = apply_psqt<+1>(j, psqt, thrAdded, featureTransformer.threatPsqtWeights.data());
-
-        store_psqt(j, toPsqtAcc.data(), psqt);
-    }
-}
-
-template<bool Forward>
-void update_accumulator_incremental(Color                     perspective,
-                                    const FeatureTransformer& featureTransformer,
-                                    const int                 bucket,
-                                    const bool                mirror,
-                                    AccumulatorState&         target_state,
-                                    const AccumulatorState&   computed) {
-
-    assert(computed.computed[perspective]);
-    assert(!target_state.computed[perspective]);
-
-    // The size must be enough to contain the largest possible update.
-    // That might depend on the feature set and generally relies on the
-    // feature set's update cost calculation to be correct and never allow
-    // updates with more added/removed features than MaxActiveDimensions.
-    PSQFeatureSet::IndexList    psqRemoved, psqAdded;
-    ThreatFeatureSet::IndexList thrRemoved, thrAdded;
-
-    const auto& dirtyPiece   = Forward ? target_state.dirtyPiece : computed.dirtyPiece;
-    const auto& dirtyThreats = Forward ? target_state.dirtyThreats : computed.dirtyThreats;
-
-    // Used solely for prefetching
-    const auto* threatBase = &featureTransformer.threatWeights[0];
-    IndexType   pfStride   = FeatureTransformer::OutputDimensions;
-
-    if constexpr (Forward)
-    {
-        ThreatFeatureSet::append_changed_indices(perspective, mirror, dirtyThreats, thrRemoved,
-                                                 thrAdded, threatBase, pfStride);
-        PSQFeatureSet::append_changed_indices(perspective, bucket, mirror, dirtyPiece, psqRemoved,
-                                              psqAdded);
-    }
-    else
-    {
-        ThreatFeatureSet::append_changed_indices(perspective, mirror, dirtyThreats, thrAdded,
-                                                 thrRemoved, threatBase, pfStride);
-        PSQFeatureSet::append_changed_indices(perspective, bucket, mirror, dirtyPiece, psqAdded,
-                                              psqRemoved);
-    }
-
-    apply_combined(perspective, featureTransformer, computed, target_state, psqAdded, psqRemoved,
-                   thrAdded, thrRemoved);
-
-    target_state.computed[perspective] = true;
-}
-
-void update_accumulator_incremental_both(const FeatureTransformer& featureTransformer,
-                                         int                       white_bucket,
-                                         bool                      white_mirror,
-                                         int                       black_bucket,
-                                         bool                      black_mirror,
-                                         AccumulatorState&         target_state,
-                                         const AccumulatorState&   computed) {
-
-    assert(computed.computed[WHITE]);
-    assert(computed.computed[BLACK]);
-    assert(!target_state.computed[WHITE]);
-    assert(!target_state.computed[BLACK]);
-
-    PSQFeatureSet::IndexList    psq_removed[COLOR_NB], psq_added[COLOR_NB];
-    ThreatFeatureSet::IndexList thr_removed[COLOR_NB], thr_added[COLOR_NB];
-
-    const auto* threat_base = &featureTransformer.threatWeights[0];
-    const auto  pf_stride   = FeatureTransformer::OutputDimensions;
-
-    ThreatFeatureSet::append_changed_indices_both(
-      white_mirror, black_mirror, target_state.dirtyThreats, thr_removed[WHITE], thr_added[WHITE],
-      thr_removed[BLACK], thr_added[BLACK], threat_base, pf_stride);
-    PSQFeatureSet::append_changed_indices(WHITE, white_bucket, white_mirror,
-                                          target_state.dirtyPiece, psq_removed[WHITE],
-                                          psq_added[WHITE]);
-    PSQFeatureSet::append_changed_indices(BLACK, black_bucket, black_mirror,
-                                          target_state.dirtyPiece, psq_removed[BLACK],
-                                          psq_added[BLACK]);
-
-    apply_combined(WHITE, featureTransformer, computed, target_state, psq_added[WHITE],
-                   psq_removed[WHITE], thr_added[WHITE], thr_removed[WHITE]);
-    apply_combined(BLACK, featureTransformer, computed, target_state, psq_added[BLACK],
-                   psq_removed[BLACK], thr_added[BLACK], thr_removed[BLACK]);
-
-    target_state.computed[WHITE] = true;
-    target_state.computed[BLACK] = true;
-}
-
-Bitboard get_changed_pieces(const std::array<Piece, SQUARE_NB>& oldPieces,
-                            const std::array<Piece, SQUARE_NB>& newPieces) {
-#if defined(USE_AVX2)
-    static_assert(sizeof(Piece) == 1);
-    Bitboard sameBB = 0;
-
-    for (int i : {0, 32, 58})
-    {
-        const __m256i old_v = _mm256_loadu_si256(reinterpret_cast<const __m256i*>(&oldPieces[i]));
-        const __m256i new_v = _mm256_loadu_si256(reinterpret_cast<const __m256i*>(&newPieces[i]));
-        const __m256i cmpEqual  = _mm256_cmpeq_epi8(old_v, new_v);
-        const u32     equalMask = _mm256_movemask_epi8(cmpEqual);
-        sameBB |= static_cast<Bitboard>(equalMask) << i;
-    }
-    return ~sameBB;
-#elif defined(USE_LASX)
-    static_assert(sizeof(Piece) == 1);
-
-    Bitboard changed = 0;
-
-    for (int i : {0, 32, 58})
-    {
-        const __m256i old_v = __lasx_xvld(reinterpret_cast<const void*>(&oldPieces[i]), 0);
-        const __m256i new_v = __lasx_xvld(reinterpret_cast<const void*>(&newPieces[i]), 0);
-        const __m256i diff  = __lasx_xvxor_v(old_v, new_v);
-        const __m256i mask  = __lasx_xvmsknz_b(diff);
-        const auto    lo    = __lasx_xvpickve2gr_d(mask, 0);
-        const auto    hi    = __lasx_xvpickve2gr_d(mask, 2);
-
-        changed |= (static_cast<Bitboard>(lo) | (static_cast<Bitboard>(hi) << 16)) << i;
-    }
-
-    return changed;
-#elif defined(USE_LSX)
-    static_assert(sizeof(Piece) == 1);
-
-    Bitboard changed = 0;
-
-    for (int i : {0, 16, 32, 48, 64, 74})
-    {
-        const __m128i old_v = __lsx_vld(reinterpret_cast<const void*>(&oldPieces[i]), 0);
-        const __m128i new_v = __lsx_vld(reinterpret_cast<const void*>(&newPieces[i]), 0);
-        const __m128i diff  = __lsx_vxor_v(old_v, new_v);
-        const __m128i mask  = __lsx_vmsknz_b(diff);
-
-        changed |= static_cast<Bitboard>(__lsx_vpickve2gr_d(mask, 0)) << i;
-    }
-
-    return changed;
-#elif defined(USE_NEON)
-    Bitboard sameBB = 0;
-
-    constexpr uint8x16_t mask_weights = {1, 2, 4, 8, 16, 32, 64, 128, 1, 2, 4, 8, 16, 32, 64, 128};
-
-    for (int i : {0, 16, 32, 48, 64, 74})
-    {
-        uint8x16_t old_v = vld1q_u8(reinterpret_cast<const u8*>(&oldPieces[i]));
-        uint8x16_t new_v = vld1q_u8(reinterpret_cast<const u8*>(&newPieces[i]));
-
-        uint8x16_t eq     = vceqq_u8(old_v, new_v);
-        uint8x16_t masked = vandq_u8(eq, mask_weights);
-        u16        mask16 = vaddv_u8(vget_low_u8(masked)) | (vaddv_u8(vget_high_u8(masked)) << 8);
-
-        sameBB |= static_cast<Bitboard>(mask16) << i;
-    }
-
-    return ~sameBB;
-#elif defined(USE_SSE2)
-    Bitboard sameBB = 0;
-
-    for (int i : {0, 16, 32, 48, 64, 74})
-    {
-        const __m128i old_v = _mm_loadu_si128(reinterpret_cast<const __m128i*>(&oldPieces[i]));
-        const __m128i new_v = _mm_loadu_si128(reinterpret_cast<const __m128i*>(&newPieces[i]));
-        const __m128i same  = _mm_cmpeq_epi8(old_v, new_v);
-
-        sameBB |= static_cast<Bitboard>(_mm_movemask_epi8(same)) << i;
-    }
-
-    return ~sameBB;
-#elif defined(USE_RVV)
-
-    #define RVV_MASK(mx, bx, offset, n) \
-        __riscv_vmv_x_s_u64m1_u64(__riscv_vreinterpret_v_u8m1_u64m1( \
-          __riscv_vreinterpret_v_b##bx##_u8m1(__riscv_vmsne_vv_i8m##mx##_b##bx( \
-            __riscv_vle8_v_i8m##mx(reinterpret_cast<const i8*>(oldPieces.data() + offset), n), \
-            __riscv_vle8_v_i8m##mx(reinterpret_cast<const i8*>(newPieces.data() + offset), n), \
-            n))))
-    #define IMPL(mx, bx) \
-        { \
-            u64 lo   = RVV_MASK(mx, bx, 0, 64); \
-            u64 tail = RVV_MASK(mx, bx, 58, 32); \
-            return Bitboard(lo) | (Bitboard(tail) << 58); \
-        }
-
-
-    usize vl = __riscv_vsetvlmax_e8m1();
-    if (vl >= 64)
-        IMPL(1, 8);
-    else if (vl == 32)
-        IMPL(2, 4);
-    else
-        IMPL(4, 2);
-
-    #undef IMPL
-    #undef RVV_MASK
-
-#else
-    Bitboard changed = 0;
-
-    for (Square sq = SQUARE_ZERO; sq < SQUARE_NB; ++sq)
-        changed |= static_cast<Bitboard>(oldPieces[sq] != newPieces[sq]) << sq;
-
-    return changed;
-#endif
-}
-
-// HalfKA data comes from the Finny table entry, while the threats are built
-// from the active threat features
-void update_accumulator_refresh_cache(Color                     perspective,
-                                      const FeatureTransformer& featureTransformer,
-                                      const Position&           pos,
-                                      AccumulatorState&         accumulator,
-                                      AccumulatorCaches&        cache) {
-
-    auto [bucket, mirror, attack_bucket] = PSQFeatureSet::make_feature_bucket(perspective, pos);
-
-    auto cache_index = AccumulatorCaches::KingCacheMaps[pos.king_square(perspective)];
-    if (cache_index < 3 && mirror)
-    {
-        cache_index += 9;
-        if (PSQFeatureSet::requires_mid_mirror(pos, perspective))
-            cache_index += 3;
-    }
-
-    auto& entry = cache[cache_index * PSQFeatureSet::AttackBucketNB + attack_bucket][perspective];
-    PSQFeatureSet::IndexList removed, added;
-
-    const Bitboard changedBB = get_changed_pieces(entry.pieces, pos.piece_array());
-    Bitboard       removedBB = changedBB & entry.pieceBB;
-    Bitboard       addedBB   = changedBB & pos.pieces();
-
-    while (removedBB)
-    {
-        Square sq = pop_lsb(removedBB);
-        removed.push_back(
-          PSQFeatureSet::make_index(perspective, sq, entry.pieces[sq], bucket, mirror));
-    }
-    while (addedBB)
-    {
-        Square sq = pop_lsb(addedBB);
-        added.push_back(
-          PSQFeatureSet::make_index(perspective, sq, pos.piece_on(sq), bucket, mirror));
-    }
-
-    entry.pieceBB = pos.pieces();
-    entry.pieces  = pos.piece_array();
-
-    ThreatFeatureSet::IndexList active;
-    ThreatFeatureSet::append_active_indices(perspective, pos, active);
-
-    accumulator.computed[perspective] = true;
-
-    Tile     acc;
-    PsqtTile psqt;
-
-    for (IndexType j = 0; j < Dimensions; increment_index(j))
-    {
-        acc = load_tile(j, entry.accumulation.data());
-
-        acc = apply_psq_features<-1>(j, acc, removed, featureTransformer);
-        acc = apply_psq_features<+1>(j, acc, added, featureTransformer);
-
-        store_tile(j, entry.accumulation.data(), acc);
-
-        acc = apply_threat_features<+1>(j, acc, active, featureTransformer);
-
-        store_tile(j, accumulator.accumulation[perspective].data(), acc);
-    }
-
-    for (IndexType j = 0; j < PSQTBuckets; increment_psqt_index(j))
-    {
-        psqt = load_psqt(j, entry.psqtAccumulation.data());
-
-        psqt = apply_psqt<-1>(j, psqt, removed, featureTransformer.psqtWeights.data());
-        psqt = apply_psqt<+1>(j, psqt, added, featureTransformer.psqtWeights.data());
-
-        store_psqt(j, entry.psqtAccumulation.data(), psqt);
-
-        psqt = apply_psqt<+1>(j, psqt, active, featureTransformer.threatPsqtWeights.data());
-
-        store_psqt(j, accumulator.psqtAccumulation[perspective].data(), psqt);
-    }
-}
-
-}
-
-}
+}  // namespace Stockfish::Eval::NNUE
diff --git a/src/nnue/nnue_accumulator.h b/src/nnue/nnue_accumulator.h
index e2fab0ff..608819cb 100644
--- a/src/nnue/nnue_accumulator.h
+++ b/src/nnue/nnue_accumulator.h
@@ -17,6 +17,7 @@
 */
 
 // Class for difference calculation of NNUE evaluation function
+// (Fairy-Stockfish xiangqi network: 16-bit feature transformer weights)
 
 #ifndef NNUE_ACCUMULATOR_H_INCLUDED
 #define NNUE_ACCUMULATOR_H_INCLUDED
@@ -36,12 +37,9 @@ class Position;
 
 namespace Stockfish::Eval::NNUE {
 
-struct alignas(CacheLineSize) Accumulator;
-
 class FeatureTransformer;
 
-// Class that holds the result of affine transformation of input features,
-// combined HalfKA + Threats
+// Class that holds the result of affine transformation of input features
 struct alignas(CacheLineSize) Accumulator {
     std::array<std::array<i16, L1>, COLOR_NB>          accumulation;
     std::array<std::array<i32, PSQTBuckets>, COLOR_NB> psqtAccumulation;
@@ -50,28 +48,13 @@ struct alignas(CacheLineSize) Accumulator {
 
 
 // AccumulatorCaches struct provides per-thread accumulator caches, where each
-// cache contains multiple entries for each of the possible king squares.
+// cache contains one entry for each of the 9 king buckets and perspective.
 // When the accumulator needs to be refreshed, the cached entry is used to more
 // efficiently update the accumulator, instead of rebuilding it from scratch.
 // This idea, was first described by Luecx (author of Koivisto) and
 // is commonly referred to as "Finny Tables".
 struct AccumulatorCaches {
 
-    // clang-format off
-    static constexpr u8 KingCacheMaps[SQUARE_NB] = {
-      0,  0,  0,  6,  0,  3,  0,  0,  0,
-      0,  0,  0,  7,  1,  4,  0,  0,  0,
-      0,  0,  0,  8,  2,  5,  0,  0,  0,
-      0,  0,  0,  0,  0,  0,  0,  0,  0,
-      0,  0,  0,  0,  0,  0,  0,  0,  0,
-      0,  0,  0,  0,  0,  0,  0,  0,  0,
-      0,  0,  0,  0,  0,  0,  0,  0,  0,
-      0,  0,  0,  8,  2,  5,  0,  0,  0,
-      0,  0,  0,  7,  1,  4,  0,  0,  0,
-      0,  0,  0,  6,  0,  3,  0,  0,  0,
-    };
-    // clang-format on
-
     template<typename Network>
     AccumulatorCaches(const Network& network) {
         clear(network);
@@ -81,14 +64,13 @@ struct AccumulatorCaches {
         std::array<BiasType, L1>                accumulation;
         std::array<PSQTWeightType, PSQTBuckets> psqtAccumulation;
         std::array<Piece, SQUARE_NB>            pieces;
-        Bitboard                                pieceBB;
 
-        // To initialize a refresh entry, we set all its bitboards empty,
-        // so we put the biases in the accumulation, without any weights on top
+        // To initialize a refresh entry, we set the board empty, so we put the
+        // biases in the accumulation, without any weights on top
         void clear(const std::array<BiasType, L1>& biases) {
             accumulation = biases;
-            std::memset(reinterpret_cast<std::byte*>(this) + offsetof(Entry, psqtAccumulation), 0,
-                        sizeof(Entry) - offsetof(Entry, psqtAccumulation));
+            psqtAccumulation.fill(0);
+            pieces.fill(NO_PIECE);
         }
     };
 
@@ -101,7 +83,7 @@ struct AccumulatorCaches {
 
     std::array<Entry, COLOR_NB>& operator[](int index) { return entries[index]; }
 
-    std::array<std::array<Entry, COLOR_NB>, (9 + 6) * PSQFeatureSet::AttackBucketNB> entries;
+    std::array<std::array<Entry, COLOR_NB>, PSQFeatureSet::KingBucketNb> entries;
 };
 
 
@@ -119,8 +101,7 @@ class AccumulatorStack {
 
     void evaluate(const Position&           pos,
                   const FeatureTransformer& featureTransformer,
-                  // Silence spurious warning on GCC 10
-                  [[maybe_unused]] AccumulatorCaches& cache) noexcept;
+                  AccumulatorCaches&        cache) noexcept;
 
    private:
     [[nodiscard]] AccumulatorState& mut_latest() noexcept;
@@ -128,27 +109,10 @@ class AccumulatorStack {
     void evaluate_side(Color                     perspective,
                        const Position&           pos,
                        const FeatureTransformer& featureTransformer,
-                       // Silence spurious warning on GCC 10
-                       [[maybe_unused]] AccumulatorCaches& cache,
-                       usize                               last_usable_accum) noexcept;
+                       AccumulatorCaches&        cache) noexcept;
 
     [[nodiscard]] usize find_last_usable_accumulator(Color perspective) const noexcept;
 
-    void forward_update_incremental(Color                     perspective,
-                                    const Position&           pos,
-                                    const FeatureTransformer& featureTransformer,
-                                    const usize               begin) noexcept;
-
-    void backward_update_incremental(Color                     perspective,
-                                     const Position&           pos,
-                                     const FeatureTransformer& featureTransformer,
-                                     const usize               end) noexcept;
-
-    void forward_update_incremental_both(const Position&           pos,
-                                         const FeatureTransformer& featureTransformer,
-                                         usize                     white_begin,
-                                         usize                     black_begin) noexcept;
-
     std::array<AccumulatorState, MaxSize> accumulators;
     usize                                 size = 1;
 };
diff --git a/src/nnue/nnue_architecture.h b/src/nnue/nnue_architecture.h
index 0cfedd51..bf33adeb 100644
--- a/src/nnue/nnue_architecture.h
+++ b/src/nnue/nnue_architecture.h
@@ -16,7 +16,10 @@
   along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
 
-// Input features and network structure used in NNUE evaluation function
+// Input features and network structure used in NNUE evaluation function.
+// This is the architecture of the Fairy-Stockfish xiangqi network
+// (Fairy-Stockfish src/nnue/nnue_architecture.h):
+//   HalfKAv2 (10530) -> 2 x 512 -> 16 -> 32 -> 1, 8 PSQT buckets, 8 layer stacks.
 
 #ifndef NNUE_ARCHITECTURE_H_INCLUDED
 #define NNUE_ARCHITECTURE_H_INCLUDED
@@ -24,48 +27,34 @@
 #include <cstdint>
 #include <iosfwd>
 
-#include "features/half_ka_v2_hm.h"
-#include "features/full_threats.h"
+#include "features/half_ka_v2_fsf.h"
 #include "layers/affine_transform.h"
-#include "layers/affine_transform_sparse_input.h"
 #include "layers/clipped_relu.h"
-#include "layers/sqr_clipped_relu.h"
 #include "nnue_common.h"
-#include "nnz_helper.h"
 
 namespace Stockfish::Eval::NNUE {
 
 // Input features used in evaluation function
-using ThreatFeatureSet = Features::FullThreats;
-using PSQFeatureSet    = Features::HalfKAv2_hm;
+using PSQFeatureSet = Features::HalfKAv2Fsf;
 
-// Number of input feature dimensions after conversion
-constexpr IndexType L1 = 1024;
-constexpr int       L2 = 32;
+// Number of input feature dimensions after conversion (per perspective)
+constexpr IndexType L1 = 512;
+constexpr int       L2 = 16;
 constexpr int       L3 = 32;
 
-constexpr IndexType PSQTBuckets = 16;
-constexpr IndexType LayerStacks = 16;
-
-// If vector instructions are enabled, we update and refresh the
-// accumulator tile by tile such that each tile fits in the CPU's
-// vector registers.
-static_assert(
-  PSQTBuckets % 16 == 0,
-  "Per feature PSQT values cannot be processed at granularity lower than 16 at a time.");
+constexpr IndexType PSQTBuckets = 8;
+constexpr IndexType LayerStacks = 8;
 
 struct NetworkArchitecture {
     static constexpr IndexType TransformedFeatureDimensions = L1;
     static constexpr int       FC_0_OUTPUTS                 = L2;
     static constexpr int       FC_1_OUTPUTS                 = L3;
 
-    Layers::AffineTransformSparseInput<TransformedFeatureDimensions, FC_0_OUTPUTS> fc_0;
-    Layers::SqrClippedReLU<FC_0_OUTPUTS, WeightScaleBits + 1>                      ac_sqr_0;
-    Layers::ClippedReLU<FC_0_OUTPUTS, WeightScaleBits + 1>                         ac_0;
-    Layers::AffineTransform<FC_0_OUTPUTS * 2, FC_1_OUTPUTS>                        fc_1;
-    Layers::SqrClippedReLU<FC_1_OUTPUTS, WeightScaleBits>                          ac_sqr_1;
-    Layers::ClippedReLU<FC_1_OUTPUTS, WeightScaleBits>                             ac_1;
-    Layers::AffineTransform<FC_0_OUTPUTS * 2 + FC_1_OUTPUTS * 2, 1>                fc_2;
+    Layers::AffineTransform<TransformedFeatureDimensions * 2, FC_0_OUTPUTS> fc_0;
+    Layers::ClippedReLU<FC_0_OUTPUTS>                                       ac_0;
+    Layers::AffineTransform<FC_0_OUTPUTS, FC_1_OUTPUTS>                     fc_1;
+    Layers::ClippedReLU<FC_1_OUTPUTS>                                       ac_1;
+    Layers::AffineTransform<FC_1_OUTPUTS, 1>                                fc_2;
 
     // Hash value embedded in the evaluation file
     static constexpr u32 get_hash_value() {
@@ -74,8 +63,6 @@ struct NetworkArchitecture {
         hashValue ^= TransformedFeatureDimensions * 2;
 
         hashValue = decltype(fc_0)::get_hash_value(hashValue);
-        // TODO: consider including hash value of ac_sqr_0 in the overall hash value.
-        // For now omitted on purpose because hash value is not written by trainer (yet)
         hashValue = decltype(ac_0)::get_hash_value(hashValue);
         hashValue = decltype(fc_1)::get_hash_value(hashValue);
         hashValue = decltype(ac_1)::get_hash_value(hashValue);
@@ -98,61 +85,35 @@ struct NetworkArchitecture {
             && fc_2.write_parameters(stream);
     }
 
-    i32 propagate(const TransformedFeatureType* transformedFeatures,
-                  const NNZInfo<L1>&            nnzInfo) const {
+    // Returns the raw output of the layer stack (Fairy-Stockfish "positional"
+    // term before division by OutputScale)
+    i32 propagate(const TransformedFeatureType* transformedFeatures) const {
         struct alignas(CacheLineSize) Buffer {
             alignas(CacheLineSize) typename decltype(fc_0)::OutputBuffer fc_0_out;
-            alignas(CacheLineSize) typename decltype(ac_sqr_0)::OutputType
-              concat_buffer[ceil_to_multiple<IndexType>(FC_0_OUTPUTS * 2 + FC_1_OUTPUTS * 2, 32)];
+            alignas(CacheLineSize) typename decltype(ac_0)::OutputBuffer ac_0_out;
             alignas(CacheLineSize) typename decltype(fc_1)::OutputBuffer fc_1_out;
+            alignas(CacheLineSize) typename decltype(ac_1)::OutputBuffer ac_1_out;
             alignas(CacheLineSize) typename decltype(fc_2)::OutputBuffer fc_2_out;
+
+            Buffer() { std::memset(this, 0, sizeof(*this)); }
         };
 
         Buffer buffer;
 
-        fc_0.propagate(transformedFeatures, buffer.fc_0_out, nnzInfo);
-#if defined(USE_PAIR_ACTIVATIONS)
-        ac_sqr_0.propagate_pair(buffer.fc_0_out, buffer.concat_buffer,
-                                buffer.concat_buffer + FC_0_OUTPUTS);
-#else
-        ac_sqr_0.propagate(buffer.fc_0_out, buffer.concat_buffer);
-        ac_0.propagate(buffer.fc_0_out, buffer.concat_buffer + FC_0_OUTPUTS);
-#endif
-
-        fc_1.propagate(buffer.concat_buffer, buffer.fc_1_out);
-#if defined(USE_PAIR_ACTIVATIONS)
-        ac_sqr_1.propagate_pair(buffer.fc_1_out, buffer.concat_buffer + FC_0_OUTPUTS * 2,
-                                buffer.concat_buffer + FC_0_OUTPUTS * 2 + FC_1_OUTPUTS);
-#else
-        ac_sqr_1.propagate(buffer.fc_1_out, buffer.concat_buffer + FC_0_OUTPUTS * 2);
-        ac_1.propagate(buffer.fc_1_out, buffer.concat_buffer + FC_0_OUTPUTS * 2 + FC_1_OUTPUTS);
-#endif
-
-        fc_2.propagate(buffer.concat_buffer, buffer.fc_2_out);
-
-        static_assert(FC_0_OUTPUTS >= 2);
-        i32 fwdOut = buffer.fc_2_out[0];
-        i32 skip_0 = buffer.fc_0_out[FC_0_OUTPUTS - 2] - buffer.fc_0_out[FC_0_OUTPUTS - 1];
-        fwdOut += skip_0;
-
-        // fwdOut is such that 1.0 is equal to HiddenOneVal*(1<<WeightScaleBits)*2 in
-        // quantized form, but we want 1.0 to be equal to 600*OutputScale
-        // to make overflow impossible we cast to int64_t
-        constexpr i64 multiplier = 600 * OutputScale;
-        constexpr i64 denominator =
-          static_cast<i64>(HiddenOneVal) * static_cast<i64>(1U << WeightScaleBits) * 2;
-
-        i32 outputValue = static_cast<i32>((static_cast<i64>(fwdOut) * multiplier) / denominator);
-        return outputValue;
+        fc_0.propagate(transformedFeatures, buffer.fc_0_out);
+        ac_0.propagate(buffer.fc_0_out, buffer.ac_0_out);
+        fc_1.propagate(buffer.ac_0_out, buffer.fc_1_out);
+        ac_1.propagate(buffer.fc_1_out, buffer.ac_1_out);
+        fc_2.propagate(buffer.ac_1_out, buffer.fc_2_out);
+
+        return buffer.fc_2_out[0];
     }
 
     usize get_content_hash() const {
         usize h = 0;
         hash_combine(h, fc_0.get_content_hash());
-        hash_combine(h, ac_sqr_0.get_content_hash());
         hash_combine(h, ac_0.get_content_hash());
         hash_combine(h, fc_1.get_content_hash());
-        // hash_combine(h, ac_sqr_1.get_content_hash()); TODO
         hash_combine(h, ac_1.get_content_hash());
         hash_combine(h, fc_2.get_content_hash());
         hash_combine(h, get_hash_value());
diff --git a/src/nnue/nnue_common.h b/src/nnue/nnue_common.h
index f2d39045..7b7c8ce3 100644
--- a/src/nnue/nnue_common.h
+++ b/src/nnue/nnue_common.h
@@ -55,20 +55,18 @@
 
 namespace Stockfish::Eval::NNUE {
 
-using BiasType         = i16;
-using ThreatWeightType = i8;
-using WeightType       = i8;
-using PSQTWeightType   = i32;
-using IndexType        = u32;
+using BiasType       = i16;
+using FtWeightType   = i16;  // Fairy-Stockfish feature transformer weights are 16-bit
+using WeightType     = i8;
+using PSQTWeightType = i32;
+using IndexType      = u32;
 
-// Version of the evaluation file
-constexpr u32 Version = 0x6A448AFAu;
+// Version of the evaluation file (Fairy-Stockfish NNUE format)
+constexpr u32 Version = 0x7AF32F20u;
 
 // Constant used in evaluation value calculation
 constexpr int OutputScale     = 16;
 constexpr int WeightScaleBits = 6;
-constexpr int FtMaxVal        = 255;
-constexpr int HiddenOneVal    = 128;
 
 // Size of cache line (in bytes)
 constexpr usize CacheLineSize = 64;
diff --git a/src/nnue/nnue_feature_transformer.h b/src/nnue/nnue_feature_transformer.h
index 55a51122..ee4ea83f 100644
--- a/src/nnue/nnue_feature_transformer.h
+++ b/src/nnue/nnue_feature_transformer.h
@@ -16,197 +16,81 @@
   along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
 
-// A class that converts the input features of the NNUE evaluation function
+// A class that converts the input features of the NNUE evaluation function.
+// Fairy-Stockfish xiangqi network: 16-bit weights, 32-bit PSQT weights, and
+// the output of each perspective is the accumulator clipped to [0, 127].
 
 #ifndef NNUE_FEATURE_TRANSFORMER_H_INCLUDED
 #define NNUE_FEATURE_TRANSFORMER_H_INCLUDED
 
 #include <algorithm>
+#include <array>
 #include <cstdint>
 #include <cstring>
 #include <iosfwd>
-#include <iterator>
 
 #include "../position.h"
 #include "../types.h"
 #include "nnue_accumulator.h"
 #include "nnue_architecture.h"
 #include "nnue_common.h"
-#include "simd.h"
 
 namespace Stockfish::Eval::NNUE {
 
-// Returns the inverse of a permutation
-template<usize Len>
-constexpr std::array<usize, Len> invert_permutation(const std::array<usize, Len>& order) {
-    std::array<usize, Len> inverse{};
-    for (usize i = 0; i < order.size(); i++)
-        inverse[order[i]] = i;
-    return inverse;
-}
-
-// Divide a byte region of size TotalSize to chunks of size
-// BlockSize, and permute the blocks by a given order
-template<usize BlockSize, typename T, usize N, usize OrderSize>
-void permute(std::array<T, N>& data, const std::array<usize, OrderSize>& order) {
-    constexpr usize TotalSize = N * sizeof(T);
-
-    static_assert(TotalSize % (BlockSize * OrderSize) == 0,
-                  "ChunkSize * OrderSize must perfectly divide TotalSize");
-
-    constexpr usize ProcessChunkSize = BlockSize * OrderSize;
-
-    std::array<std::byte, ProcessChunkSize> buffer{};
-
-    std::byte* const bytes = reinterpret_cast<std::byte*>(data.data());
-
-    for (usize i = 0; i < TotalSize; i += ProcessChunkSize)
-    {
-        std::byte* const values = &bytes[i];
-
-        for (usize j = 0; j < OrderSize; j++)
-        {
-            auto* const buffer_chunk = &buffer[j * BlockSize];
-            auto* const value_chunk  = &values[order[j] * BlockSize];
-
-            std::copy(value_chunk, value_chunk + BlockSize, buffer_chunk);
-        }
-
-        std::copy(std::begin(buffer), std::end(buffer), values);
-    }
-}
-
 // Input feature converter
 class FeatureTransformer {
+
+   public:
     // Number of output dimensions for one side
     static constexpr IndexType HalfDimensions = L1;
 
-   public:
     // Output type
     using OutputType = TransformedFeatureType;
 
     // Number of input/output dimensions
-    static constexpr IndexType ThreatInputDimensions = ThreatFeatureSet::Dimensions;
-    static constexpr IndexType PsqDimensions         = PSQFeatureSet::Dimensions;
-    static constexpr IndexType InputDimensions       = PsqDimensions + ThreatInputDimensions;
-    static constexpr IndexType OutputDimensions      = HalfDimensions;
-    static constexpr IndexType ThreatWeightSize      = ThreatInputDimensions * HalfDimensions;
-    static constexpr IndexType ThreatPsqtWeightSize  = ThreatInputDimensions * PSQTBuckets;
-
-    using BiasesArray       = std::array<BiasType, HalfDimensions>;
-    using WeightArray       = std::array<WeightType, HalfDimensions * PsqDimensions>;
-    using ThreatWeightArray = std::array<ThreatWeightType, ThreatWeightSize>;
-    using PsqtWeightArray   = std::array<PSQTWeightType, PSQTBuckets * PsqDimensions>;
-    using ThreatPsqtArray   = std::array<PSQTWeightType, ThreatPsqtWeightSize>;
+    static constexpr IndexType InputDimensions  = PSQFeatureSet::Dimensions;
+    static constexpr IndexType OutputDimensions = HalfDimensions * 2;
 
     // Size of forward propagation buffer
     static constexpr usize BufferSize = OutputDimensions * sizeof(OutputType);
 
-    // Store the order by which 128-bit blocks of a 1024-bit data must
-    // be permuted so that calling packus on adjacent vectors of 16-bit
-    // integers loaded from the data results in the pre-permutation order
-    static constexpr auto PackusEpi16Order = []() -> std::array<usize, 8> {
-#if defined(USE_AVX512)
-        // _mm512_packus_epi16 after permutation:
-        // |   0   |   2   |   4   |   6   | // Vector 0
-        // |   1   |   3   |   5   |   7   | // Vector 1
-        // | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | // Packed Result
-        return {0, 2, 4, 6, 1, 3, 5, 7};
-#elif defined(USE_AVX2) || defined(USE_LASX)
-        // _mm256_packus_epi16 after permutation:
-        // |   0   |   2   |  |   4   |   6   | // Vector 0, 2
-        // |   1   |   3   |  |   5   |   7   | // Vector 1, 3
-        // | 0 | 1 | 2 | 3 |  | 4 | 5 | 6 | 7 | // Packed Result
-        return {0, 2, 1, 3, 4, 6, 5, 7};
-#else
-        return {0, 1, 2, 3, 4, 5, 6, 7};
-#endif
-    }();
-
-    static constexpr auto InversePackusEpi16Order = invert_permutation(PackusEpi16Order);
-
-    static constexpr u32 combine_hash(std::initializer_list<u32> hashes) {
-        u32 hash = 0;
-        for (const auto component_hash : hashes)
-        {
-            hash = (hash << 1) | (hash >> 31);
-            hash ^= component_hash;
-        }
-        return hash;
-    }
-
     // Hash value embedded in the evaluation file
     static constexpr u32 get_hash_value() {
-        return combine_hash({ThreatFeatureSet::HashValue, PSQFeatureSet::HashValue})
-             ^ (OutputDimensions * 2);
-    }
-
-    void permute_weights() {
-        permute<16>(biases, PackusEpi16Order);
-        permute<8>(weights, PackusEpi16Order);
-        permute<8>(threatWeights, PackusEpi16Order);
-    }
-
-    void unpermute_weights() {
-        permute<16>(biases, InversePackusEpi16Order);
-        permute<8>(weights, InversePackusEpi16Order);
-        permute<8>(threatWeights, InversePackusEpi16Order);
+        return PSQFeatureSet::HashValue ^ OutputDimensions;
     }
 
     // Read network parameters
     bool read_parameters(std::istream& stream) {
-        read_leb_128(stream, biases);
-
-        read_little_endian(stream, threatWeights.data(), ThreatWeightSize);
-        read_leb_128(stream, threatPsqtWeights.data(), ThreatPsqtWeightSize);
-
-        read_little_endian(stream, weights.data(), weights.size());
-        read_leb_128(stream, psqtWeights);
-
-        permute_weights();
-
+        read_little_endian<BiasType>(stream, biases.data(), biases.size());
+        read_little_endian<FtWeightType>(stream, weights.data(), weights.size());
+        read_little_endian<PSQTWeightType>(stream, psqtWeights.data(), psqtWeights.size());
         return !stream.fail();
     }
 
     // Write network parameters
     bool write_parameters(std::ostream& stream) const {
-        std::unique_ptr<FeatureTransformer> copy = std::make_unique<FeatureTransformer>(*this);
-
-        copy->unpermute_weights();
-
-        write_leb_128<BiasType>(stream, copy->biases);
-
-        write_little_endian(stream, copy->threatWeights.data(), ThreatWeightSize);
-        write_leb_128(stream, copy->threatPsqtWeights.data(), ThreatPsqtWeightSize);
-
-        write_little_endian(stream, copy->weights.data(), copy->weights.size());
-        write_leb_128<PSQTWeightType>(stream, copy->psqtWeights);
-
+        write_little_endian<BiasType>(stream, biases.data(), biases.size());
+        write_little_endian<FtWeightType>(stream, weights.data(), weights.size());
+        write_little_endian<PSQTWeightType>(stream, psqtWeights.data(), psqtWeights.size());
         return !stream.fail();
     }
 
     usize get_content_hash() const {
         usize h = 0;
-
         hash_combine(h, get_raw_data_hash(biases));
         hash_combine(h, get_raw_data_hash(weights));
         hash_combine(h, get_raw_data_hash(psqtWeights));
-
-        hash_combine(h, get_raw_data_hash(threatWeights));
-        hash_combine(h, get_raw_data_hash(threatPsqtWeights));
-
         hash_combine(h, get_hash_value());
-
         return h;
     }
 
-    // Convert input features
-    i32 transform(const Position&                             pos,
-                  AccumulatorStack&                           accumulatorStack,
-                  AccumulatorCaches&                          cache,
-                  OutputType*                                 output,
-                  int                                         bucket,
-                  [[maybe_unused]] NNZInfo<OutputDimensions>& nnzInfo) const {
+    // Convert input features. Returns the raw PSQT term (Fairy-Stockfish
+    // "materialist", before division by OutputScale).
+    i32 transform(const Position&    pos,
+                  AccumulatorStack&  accumulatorStack,
+                  AccumulatorCaches& cache,
+                  OutputType*        output,
+                  int                bucket) const {
         accumulatorStack.evaluate(pos, *this, cache);
         const auto& accumulatorState = accumulatorStack.latest();
 
@@ -219,188 +103,48 @@ class FeatureTransformer {
         const auto& accumulation = accumulatorState.accumulation;
 
         for (IndexType p = 0; p < 2; ++p)
-            transform_perspective(accumulation[perspectives[p]], output, p, nnzInfo);
+            clip_perspective(accumulation[perspectives[p]].data(), output + HalfDimensions * p);
 
         return psqt;
     }
 
-   private:
-    static void transform_perspective(const std::array<i16, HalfDimensions>&      accumulation,
-                                      OutputType*                                 output,
-                                      IndexType                                   perspective,
-                                      [[maybe_unused]] NNZInfo<OutputDimensions>& nnzInfo) {
-
-        using namespace SIMD;
-        const IndexType offset = (HalfDimensions / 2) * perspective;
+    alignas(CacheLineSize) std::array<BiasType, HalfDimensions> biases;
+    alignas(CacheLineSize) std::array<FtWeightType, HalfDimensions * InputDimensions> weights;
+    alignas(CacheLineSize) std::array<PSQTWeightType, InputDimensions * PSQTBuckets> psqtWeights;
 
-#if defined(VECTOR)
-
-        [[maybe_unused]] auto cursor = nnzInfo.make_cursor(perspective);
-
-        constexpr IndexType OutputChunkSize = MaxChunkSize;
-        static_assert((HalfDimensions / 2) % OutputChunkSize == 0);
-        constexpr IndexType NumOutputChunks = HalfDimensions / 2 / OutputChunkSize;
-
-        [[maybe_unused]] const vec_t   Zero  = vec_zero();
-        [[maybe_unused]] const vec_t   FtMax = vec_set_16(FtMaxVal);
-        [[maybe_unused]] constexpr int shift = 7;
-
-        const vec_t* in0 = reinterpret_cast<const vec_t*>(&accumulation[0]);
-        const vec_t* in1 = reinterpret_cast<const vec_t*>(&accumulation[HalfDimensions / 2]);
-        vec_t*       out = reinterpret_cast<vec_t*>(output + offset);
-
-        // Per the NNUE architecture, here we want to multiply pairs of
-        // clipped elements and divide the product by 512. To do this,
-        // we can naively perform min/max operation to clip each of the
-        // four int16 vectors, mullo pairs together, then pack them into
-        // one int8 vector. However, there exists a faster way.
-
-        // The idea here is to use the implicit clipping from packus to
-        // save us two vec_max_16 instructions. This clipping works due
-        // to the fact that any int16 integer below zero will be zeroed
-        // on packus.
-
-        // Consider the case where the second element is negative.
-        // If we do standard clipping, that element will be zero, which
-        // means our pairwise product is zero. If we perform packus and
-        // remove the lower-side clip for the second element, then our
-        // product before packus will be negative, and is zeroed on pack.
-        // The two operations produce equivalent results, but the second
-        // one (using packus) saves one max operation per pair.
-
-        // But here we run into a problem: mullo does not preserve the
-        // sign of the multiplication. We can get around this by doing
-        // mulhi, which keeps the sign. But that requires an additional
-        // tweak.
-
-        // mulhi cuts off the last 16 bits of the resulting product,
-        // which is the same as performing a rightward shift of 16 bits.
-        // We can use this to our advantage. Recall that we want to
-        // divide the final product by 512, which is equivalent to a
-        // 9-bit right shift. Intuitively, if we shift the clipped
-        // value left by 7, and perform mulhi, which shifts the product
-        // right by 16 bits, then we will net a right shift of 9 bits.
-
-        for (IndexType j = 0; j < NumOutputChunks; j += 2)
-        {
-            vec_t packed[2];
-            for (IndexType k = 0; k < 2; ++k)
-            {
-                const IndexType i = (j + k) * 2;
-
-                vec_t acc0a = in0[i + 0];
-                vec_t acc0b = in0[i + 1];
-                vec_t acc1a = in1[i + 0];
-                vec_t acc1b = in1[i + 1];
-
-                static_assert(FtMaxVal == 255);
-
-    #if defined(USE_NEON)
-                uint16x8_t mul0 = vmull_u8(vqmovun_s16(acc0a), vqmovun_s16(acc1a));
-                uint16x8_t mul1 = vmull_u8(vqmovun_s16(acc0b), vqmovun_s16(acc1b));
-
-                uint8x16x2_t uzp = vuzpq_u8(vreinterpretq_u8_u16(mul0), vreinterpretq_u8_u16(mul1));
-                uint8x16_t   pab = vshrq_n_u8(uzp.val[1], 1);
-                vec_t        result = reinterpret_cast<vec_t>(pab);
-    #elif defined(USE_LSX) || defined(USE_LASX)
-                vec_t pa = vec_packus_16(acc0a, acc0b);
-                vec_t pb = vec_packus_16(acc1a, acc1b);
-
-                vec_t hi     = vec_mulhi_8(pa, pb);
-                vec_t result = vec_srli_8(hi, 1);
-    #elif defined(__wasm__)
-                // _mm_mulhi_epi16 is lowered to 32-bit multiplies, so we take
-                // a similar approach as the NEON path.
-                vec_t mul0 = vec_packus_16(acc0a, acc0b);
-                vec_t mul1 = vec_packus_16(acc1a, acc1b);
-
-                vec_t low = wasm_u16x8_extmul_low_u8x16(mul0, mul1);
-                vec_t hi  = wasm_u16x8_extmul_high_u8x16(mul0, mul1);
-
-                // equivalent to vuzp2_u8
-                vec_t merged = wasm_i8x16_shuffle(low, hi, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21,
-                                                  23, 25, 27, 29, 31);
-                vec_t result = wasm_u8x16_shr(merged, 1);
+   private:
+    // output[i] = clamp(accumulation[i], 0, 127)
+    static void clip_perspective(const i16* in, OutputType* out) {
+#if defined(USE_SSE2)
+        constexpr IndexType NumChunks = HalfDimensions / 16;
+    #ifdef USE_SSE41
+        const __m128i Zero = _mm_setzero_si128();
     #else
-                vec_t sum0a = vec_slli_16(vec_max_16(vec_min_16(acc0a, FtMax), Zero), shift);
-                vec_t sum0b = vec_slli_16(vec_max_16(vec_min_16(acc0b, FtMax), Zero), shift);
-                vec_t sum1a = vec_min_16(acc1a, FtMax);
-                vec_t sum1b = vec_min_16(acc1b, FtMax);
-
-                vec_t pa = vec_mulhi_16(sum0a, sum1a);
-                vec_t pb = vec_mulhi_16(sum0b, sum1b);
-
-                vec_t result = vec_packus_16(pa, pb);
+        const __m128i k0x80s = _mm_set1_epi8(-128);
     #endif
-
-                packed[k] = out[j + k] = result;
-            }
-
-            cursor.record2(packed[0], packed[1]);
-        }
-
-#elif defined(USE_RVV)
-
-        usize       j  = 0;
-        usize       VL = __riscv_vsetvlmax_e8m1();
-        vuint8m1_t  vid8;
-        vuint16m2_t vid16;
-        if (VL <= 256)
-            vid8 = __riscv_vid_v_u8m1(VL);
-        else
-            vid16 = __riscv_vid_v_u16m2(VL);
-
-        for (usize vl; j < HalfDimensions / 2; j += vl)
+        const auto vin  = reinterpret_cast<const __m128i*>(in);
+        auto       vout = reinterpret_cast<__m128i*>(out);
+        for (IndexType j = 0; j < NumChunks; ++j)
         {
-            vl = __riscv_vsetvl_e16m2(HalfDimensions / 2 - j);
-
-            vint16m2_t acc0 = __riscv_vle16_v_i16m2(&accumulation[j], vl);
-            vint16m2_t acc1 = __riscv_vle16_v_i16m2(&accumulation[j + HalfDimensions / 2], vl);
-
-            acc0 = __riscv_vmax(acc0, 0, vl);
-            acc1 = __riscv_vmax(acc1, 0, vl);
-
-            vuint8m1_t pa = __riscv_vnclipu(__riscv_vreinterpret_u16m2(acc0), 0, 0, vl);
-            vuint8m1_t pb = __riscv_vnclipu(__riscv_vreinterpret_u16m2(acc1), 0, 0, vl);
-
-            vuint8m1_t hi     = __riscv_vmulhu(pa, pb, vl);
-            vuint8m1_t result = __riscv_vsrl(hi, 1, vl);
-
-            __riscv_vse8(&output[offset + j], result, vl);
-
-            vbool8_t    m   = __riscv_vmsne(result, 0, vl);
-            usize       cnt = __riscv_vcpop(m, vl);
-            vuint16m2_t vidx;
-            if (VL <= 256)
-                vidx = __riscv_vzext_vf2(__riscv_vcompress(vid8, m, vl), cnt);
-            else
-                vidx = __riscv_vcompress(vid16, m, vl);
-            __riscv_vse16(&nnzInfo.nnz[nnzInfo.count], __riscv_vadd(vidx, offset + j, cnt), cnt);
-            nnzInfo.count += cnt;
+            const __m128i packed = _mm_packs_epi16(vin[j * 2 + 0], vin[j * 2 + 1]);
+    #ifdef USE_SSE41
+            vout[j] = _mm_max_epi8(packed, Zero);
+    #else
+            vout[j] = _mm_subs_epi8(_mm_adds_epi8(packed, k0x80s), k0x80s);
+    #endif
         }
-
+#elif defined(USE_NEON)
+        constexpr IndexType NumChunks = HalfDimensions / 8;
+        const int8x8_t      Zero      = {0};
+        const auto          vin       = reinterpret_cast<const int16x8_t*>(in);
+        auto                vout      = reinterpret_cast<int8x8_t*>(out);
+        for (IndexType j = 0; j < NumChunks; ++j)
+            vout[j] = vmax_s8(vqmovn_s16(vin[j]), Zero);
 #else
-
-        for (IndexType j = 0; j < HalfDimensions / 2; ++j)
-        {
-            BiasType sum0 = accumulation[j];
-            BiasType sum1 = accumulation[j + HalfDimensions / 2];
-
-            sum0 = std::clamp<BiasType>(sum0, 0, FtMaxVal);
-            sum1 = std::clamp<BiasType>(sum1, 0, FtMaxVal);
-
-            output[offset + j] = static_cast<OutputType>(unsigned(sum0 * sum1) / 512);
-        }
-
+        for (IndexType j = 0; j < HalfDimensions; ++j)
+            out[j] = static_cast<OutputType>(std::clamp<int>(in[j], 0, 127));
 #endif
     }
-
-   public:
-    alignas(CacheLineSize) BiasesArray biases;
-    alignas(CacheLineSize) WeightArray weights;
-    alignas(CacheLineSize) ThreatWeightArray threatWeights;
-    alignas(CacheLineSize) PsqtWeightArray psqtWeights;
-    alignas(CacheLineSize) ThreatPsqtArray threatPsqtWeights;
 };
 
 }  // namespace Stockfish::Eval::NNUE
diff --git a/src/nnue/nnz_helper.h b/src/nnue/nnz_helper.h
deleted file mode 100644
index bb5d309d..00000000
--- a/src/nnue/nnz_helper.h
+++ /dev/null
@@ -1,171 +0,0 @@
-/*
-  Stockfish, a UCI chess playing engine derived from Glaurung 2.1
-  Copyright (C) 2004-2026 The Stockfish developers (see AUTHORS file)
-
-  Stockfish is free software: you can redistribute it and/or modify
-  it under the terms of the GNU General Public License as published by
-  the Free Software Foundation, either version 3 of the License, or
-  (at your option) any later version.
-
-  Stockfish is distributed in the hope that it will be useful,
-  but WITHOUT ANY WARRANTY; without even the implied warranty of
-  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
-  GNU General Public License for more details.
-
-  You should have received a copy of the GNU General Public License
-  along with this program.  If not, see <http://www.gnu.org/licenses/>.
-*/
-
-#ifndef NNZ_HELPER_H_INCLUDED
-#define NNZ_HELPER_H_INCLUDED
-
-#include <utility>
-
-#include "nnue_common.h"
-#include "simd.h"
-
-namespace Stockfish::Eval::NNUE {
-
-template<usize Dimensions>
-struct NNZInfo {
-
-#if defined(USE_AVX512)
-    unsigned count = 0;
-    // indices of non-zero chunks
-    u16 nnz[Dimensions / 4];
-
-    #ifdef USE_AVX512ICL
-    alignas(64) static constexpr auto Indices = []() {
-        std::array<std::array<u16, 32>, 2> indices{};
-        for (int i = 0; i < 2; ++i)
-        {
-            indices[i] = {0, 1, 2,  3,  16, 17, 18, 19, 4,  5,  6,  7,  20, 21, 22, 23,
-                          8, 9, 10, 11, 24, 25, 26, 27, 12, 13, 14, 15, 28, 29, 30, 31};
-            for (u16& m : indices[i])
-                m += u16(i * Dimensions / 8);
-        }
-        return indices;
-    }();
-    #else
-    alignas(64) static constexpr auto Indices = []() {
-        std::array<std::array<u32, 16>, 2> indices{};
-        for (int i = 0; i < 2; ++i)
-        {
-            indices[i] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15};
-            for (u32& m : indices[i])
-                m += i * Dimensions / 8;
-        }
-        return indices;
-    }();
-    #endif
-
-    struct NNZCursor {
-        NNZInfo& info;
-        __m512i  indices;
-        unsigned count;
-
-        NNZCursor(NNZInfo& info_, bool perspective, unsigned count_) :
-            info(info_),
-            count(count_) {
-            indices = _mm512_load_si512(&Indices[perspective]);
-        }
-
-        void record2(SIMD::vec_t neurons1, SIMD::vec_t neurons2) {
-    #if defined(USE_AVX512ICL)
-            const __m512i increment = _mm512_set1_epi16(32);
-
-            // Get a bitmask and gather non zero indices
-            const __m512i   inputV01 = _mm512_packs_epi32(neurons1, neurons2);
-            const __mmask32 nnzMask  = _mm512_test_epi16_mask(inputV01, inputV01);
-
-            // Avoid _mm512_mask_compressstoreu_epi16() as it's 256 uOps on Zen4
-            __m512i nnzIndices = _mm512_maskz_compress_epi16(nnzMask, indices);
-            _mm512_storeu_si512(info.nnz + count, nnzIndices);
-
-            count += popcount(nnzMask);
-            indices = _mm512_add_epi16(indices, increment);
-    #else
-            const __m512i increment = _mm512_set1_epi32(16);
-
-            for (auto neurons : {neurons1, neurons2})
-            {
-                // Get a bitmask and gather non zero indices
-                const __mmask16 nnzMask = _mm512_test_epi32_mask(neurons, neurons);
-                const __m512i   nnzV    = _mm512_maskz_compress_epi32(nnzMask, indices);
-                _mm512_mask_cvtepi32_storeu_epi16(info.nnz + count, 0xFFFF, nnzV);
-
-                count += popcount(nnzMask);
-                indices = _mm512_add_epi32(indices, increment);
-            }
-    #endif
-        }
-
-        ~NNZCursor() { info.count = count; }
-    };
-
-    NNZCursor make_cursor(bool perspective) { return {*this, perspective, count}; }
-#elif defined(USE_RVV)
-    usize count = 0;
-    u16   nnz[Dimensions];  // indices of non-zero chunks
-#else
-    // Each 8-bit chunk
-    alignas(8) u8 bitset[(Dimensions + 31) / 32];
-
-    struct NNZCursor {
-        u8* out;
-
-        NNZCursor(NNZInfo& info, bool perspective) {
-            out = info.bitset + perspective * Dimensions / 64;
-        }
-
-    #if (defined(USE_SSSE3) || defined(USE_LSX) || defined(USE_LASX) || (USE_NEON >= 8))
-        void record2(SIMD::vec_t neurons1, SIMD::vec_t neurons2) {
-            using namespace SIMD;
-
-        #ifdef USE_NEON
-            alignas(16) static constexpr u16 Mask8[8] = {1, 16, 2, 32, 4, 64, 8, 128};
-
-            uint32x4_t n1 = vreinterpretq_u32_s16(neurons1);
-            uint32x4_t n2 = vreinterpretq_u32_s16(neurons2);
-
-            const uint32x4_t t1 = vtstq_u32(n1, n1);
-            const uint32x4_t t2 = vtstq_u32(n2, n2);
-
-            const uint16x8_t packed =
-              vtrn1q_u16(vreinterpretq_u16_u32(t1), vreinterpretq_u16_u32(t2));
-            const uint16x8_t bits = vandq_u16(packed, vld1q_u16(Mask8));
-
-            *out++ = vaddvq_u16(bits);
-        #elif defined(__wasm__)
-            __m128i packed = _mm_packus_epi32(neurons1, neurons2);
-            packed         = _mm_packs_epi16(packed, packed);
-            *out++         = ~_mm_movemask_epi8(_mm_cmpeq_epi8(packed, _mm_setzero_si128()));
-        #else
-            auto m1 = vec_nnz(neurons1);
-            auto m2 = vec_nnz(neurons2);
-
-            if (sizeof(neurons1) == 16)
-            {
-                *out++ = m1 + (m2 << 4);
-            }
-            else
-            {
-                usize bytes = sizeof(neurons1) / 32;
-                memcpy(out, &m1, bytes);
-                out += bytes;
-                memcpy(out, &m2, bytes);
-                out += bytes;
-            }
-        #endif
-        }
-    #elif defined(VECTOR)
-        void record2(SIMD::vec_t, SIMD::vec_t) {}
-    #endif
-    };
-
-    NNZCursor make_cursor(bool perspective) { return {*this, perspective}; }
-#endif
-};
-}  // namespace Stockfish::Eval::NNUE
-
-#endif
diff --git a/src/nnue/simd.h b/src/nnue/simd.h
index d77c6066..3bb6dcad 100644
--- a/src/nnue/simd.h
+++ b/src/nnue/simd.h
@@ -51,9 +51,8 @@
 
 namespace Stockfish::Eval::NNUE::SIMD {
 
-#if defined(USE_AVX2)
-    #define USE_PAIR_ACTIVATIONS
-#endif
+// Pair activations (Pikafish's own architecture) are not used by the
+// Fairy-Stockfish network, so USE_PAIR_ACTIVATIONS is never defined.
 
 // If vector instructions are enabled, we update and refresh the
 // accumulator tile by tile such that each tile fits in the CPU's
diff --git a/src/position.cpp b/src/position.cpp
index bfca22b9..17bde234 100644
--- a/src/position.cpp
+++ b/src/position.cpp
@@ -36,8 +36,6 @@
 #include "history.h"
 #include "misc.h"
 #include "movegen.h"
-#include "nnue/nnue_common.h"
-#include "nnue/nnue_architecture.h"
 #include "tt.h"
 #include "uci.h"
 
@@ -45,6 +43,30 @@ using std::string;
 
 namespace Stockfish {
 
+namespace {
+
+// Squares a piece can legally stand on (used to validate FEN strings)
+constexpr Bitboard ValidBB[PIECE_NB]{
+  0,                                                                                        // _
+  HalfBB[WHITE] | HalfBB[BLACK],                                                            // R
+  ((Rank0BB | Rank2BB) & (FileDBB | FileFBB)) | (Rank1BB & FileEBB),                        // A
+  HalfBB[WHITE] | HalfBB[BLACK],                                                            // C
+  PawnBB[WHITE],                                                                            // P
+  HalfBB[WHITE] | HalfBB[BLACK],                                                            // N
+  ((Rank0BB | Rank4BB) & (FileCBB | FileGBB)) | (Rank2BB & (FileABB | FileEBB | FileIBB)),  // B
+  HalfBB[WHITE] & Palace,                                                                   // K
+  0,                                                                                        // _
+  HalfBB[WHITE] | HalfBB[BLACK],                                                            // r
+  ((Rank7BB | Rank9BB) & (FileDBB | FileFBB)) | (Rank8BB & FileEBB),                        // a
+  HalfBB[WHITE] | HalfBB[BLACK],                                                            // c
+  PawnBB[BLACK],                                                                            // p
+  HalfBB[WHITE] | HalfBB[BLACK],                                                            // n
+  ((Rank5BB | Rank9BB) & (FileCBB | FileGBB)) | (Rank7BB & (FileABB | FileEBB | FileIBB)),  // b
+  HalfBB[BLACK] & Palace,                                                                   // k
+};
+
+}
+
 using namespace Attacks;
 
 namespace Zobrist {
@@ -137,7 +159,6 @@ std::optional<PositionSetError> Position::set(const string& fenStr, StateInfo* s
     std::memset(si, 0, sizeof(StateInfo));
     st = si;
 
-    midEncoding[WHITE] = midEncoding[BLACK] = Eval::NNUE::Features::HalfKAv2_hm::BalanceEncoding;
 
     ss >> std::noskipws;
 
@@ -216,10 +237,7 @@ std::optional<PositionSetError> Position::set(const string& fenStr, StateInfo* s
 
         for (PieceType pt : {ADVISOR, PAWN, BISHOP, KING})
         {
-            Bitboard valid = Eval::NNUE::Features::HalfKAv2_hm::ValidBB[make_piece(c, pt)];
-            // NNUE mirroring feature does not allow white king on the right flank, we allow here.
-            if (c == WHITE && pt == KING)
-                valid = HalfBB[WHITE] & Palace;
+            Bitboard valid = ValidBB[make_piece(c, pt)];
             if (pieces(c, pt) & ~valid)
                 return PositionSetError(std::string("Unsupported position. ")
                                         + (c == WHITE ? "WHITE " : "BLACK ") + PieceTypeToStr[pt]
@@ -548,8 +566,6 @@ void Position::do_move(Move                      m,
                        const TranspositionTable* tt      = nullptr,
                        const SharedHistories*    history = nullptr) {
 
-    using namespace Eval::NNUE;
-
     assert(m.is_ok());
     assert(&newSt != st);
 
@@ -578,8 +594,7 @@ void Position::do_move(Move                      m,
     }
     ++st->pliesFromNull;
 
-    auto& dts = dirties.dirtyThreats;
-    auto& dp  = dirties.dirtyPiece;
+    auto& dp = dirties.dirtyPiece;
 
     Color  us       = sideToMove;
     Color  them     = ~us;
@@ -656,39 +671,13 @@ void Position::do_move(Move                      m,
         prefetch(&history->nonpawn_correction_entry<BLACK>(*this));
     }
 
-    bool mirror_before[2] = {
-      PSQFeatureSet::KingBuckets[king_square(us)][king_square(them)]
-                                [PSQFeatureSet::requires_mid_mirror(*this, us)]
-                                  .second,
-      PSQFeatureSet::KingBuckets[king_square(them)][king_square(us)]
-                                [PSQFeatureSet::requires_mid_mirror(*this, them)]
-                                  .second};
-    dp.requires_refresh[them] = false;
-    dp.requires_refresh[us]   = pc == make_piece(us, KING);
-
     if (captured)
     {
-        auto attack_bucket_before = PSQFeatureSet::make_attack_bucket(*this, them);
-
-        remove_piece(from, &dts);
-        swap_piece(to, pc, &dts);
-
-        auto attack_bucket_after = PSQFeatureSet::make_attack_bucket(*this, them);
-
-        dp.requires_refresh[them] |= (attack_bucket_before != attack_bucket_after);
+        remove_piece(from);
+        swap_piece(to, pc);
     }
     else
-        move_piece(from, to, &dts);
-
-    bool mirror_after[2] = {
-      PSQFeatureSet::KingBuckets[king_square(us)][king_square(them)]
-                                [PSQFeatureSet::requires_mid_mirror(*this, us)]
-                                  .second,
-      PSQFeatureSet::KingBuckets[king_square(them)][king_square(us)]
-                                [PSQFeatureSet::requires_mid_mirror(*this, them)]
-                                  .second};
-    dp.requires_refresh[us] |= (mirror_before[0] != mirror_after[0]);
-    dp.requires_refresh[them] |= (mirror_before[1] != mirror_after[1]);
+        move_piece(from, to);
 
     // Set capture piece
     st->capturedPiece = captured;
@@ -743,170 +732,6 @@ void Position::undo_move(Move m) {
     assert(pos_is_ok());
 }
 
-inline void add_dirty_threat(DirtyThreats* const dts,
-                             bool                PutPiece,
-                             Piece               pc,
-                             Piece               threatened,
-                             Square              s,
-                             Square              threatenedSq) {
-    dts->list.push_back({pc, threatened, s, threatenedSq, PutPiece});
-}
-
-
-template<bool ComputeRay>
-void Position::update_piece_threats(Piece pc, bool putPiece, Square s, DirtyThreats* const dts) {
-    Bitboard occupied = pieces();
-
-    const Bitboard rAttacks = attacks_bb<ROOK>(s, occupied);
-    const Bitboard cAttacks = attacks_bb<CANNON>(s, occupied);
-
-    // Outgoing threats
-    Bitboard threatened;
-
-    switch (type_of(pc))
-    {
-    case PAWN :
-        threatened = attacks_bb<PAWN>(s, color_of(pc));
-        break;
-    case ROOK :
-        threatened = rAttacks;
-        break;
-    case CANNON :
-        threatened = cAttacks;
-        break;
-
-    default :
-        threatened = attacks_bb(type_of(pc), s, occupied);
-    }
-
-    threatened &= occupied;
-
-    while (threatened)
-    {
-        Square threatenedSq = pop_lsb(threatened);
-        Piece  threatenedPc = piece_on(threatenedSq);
-
-        assert(threatenedSq != s);
-        assert(threatenedPc);
-
-        add_dirty_threat(dts, putPiece, pc, threatenedPc, s, threatenedSq);
-    }
-
-    // Incoming threats
-    Bitboard incoming_threats = (attacks_bb<PAWN_TO>(s, WHITE) & pieces(WHITE, PAWN))
-                              | (attacks_bb<PAWN_TO>(s, BLACK) & pieces(BLACK, PAWN))
-                              | (attacks_bb<KNIGHT_TO>(s, occupied) & pieces(KNIGHT))
-                              | (attacks_bb<BISHOP>(s, occupied) & pieces(BISHOP))
-                              | (attacks_bb<ADVISOR>(s) & pieces(ADVISOR))
-                              | (attacks_bb<KING>(s) & pieces(KING));
-
-    // Discovered threats
-    if constexpr (ComputeRay)
-    {
-        // Rooks threat pieces on the other side
-        Bitboard sliders = rAttacks & pieces(ROOK);
-        while (sliders)
-        {
-            Square sliderSq = pop_lsb(sliders);
-            Piece  slider   = piece_on(sliderSq);
-
-            const Bitboard discovered = ray_pass_bb(sliderSq, s) & rAttacks & occupied;
-
-            assert(!more_than_one(discovered));
-            if (discovered)
-            {
-                const Square threatenedSq = lsb(discovered);
-                const Piece  threatenedPc = piece_on(threatenedSq);
-                add_dirty_threat(dts, !putPiece, slider, threatenedPc, sliderSq, threatenedSq);
-            }
-
-            add_dirty_threat(dts, putPiece, slider, pc, sliderSq, s);
-        }
-        // Cannons threat pieces on the other side
-        sliders = cAttacks & pieces(CANNON);
-        while (sliders)
-        {
-            Square sliderSq = pop_lsb(sliders);
-            Piece  slider   = piece_on(sliderSq);
-
-            // Jumping over the first piece before 's'
-            const Bitboard discovered = ray_pass_bb(sliderSq, s) & rAttacks & occupied;
-
-            assert(!more_than_one(discovered));
-            if (discovered)
-            {
-                const Square threatenedSq = lsb(discovered);
-                const Piece  threatenedPc = piece_on(threatenedSq);
-                add_dirty_threat(dts, !putPiece, slider, threatenedPc, sliderSq, threatenedSq);
-            }
-
-            add_dirty_threat(dts, putPiece, slider, pc, sliderSq, s);
-        }
-        sliders = rAttacks & pieces(CANNON);
-        while (sliders)
-        {
-            Square sliderSq = pop_lsb(sliders);
-            Piece  slider   = piece_on(sliderSq);
-
-            // Jumping over 's'
-            Bitboard discovered = ray_pass_bb(sliderSq, s) & rAttacks & occupied;
-
-            assert(!more_than_one(discovered));
-            if (discovered)
-            {
-                const Square threatenedSq = lsb(discovered);
-                const Piece  threatenedPc = piece_on(threatenedSq);
-                add_dirty_threat(dts, putPiece, slider, threatenedPc, sliderSq, threatenedSq);
-            }
-
-            // Jumping over the first piece after 's'
-            discovered = ray_pass_bb(sliderSq, s) & cAttacks & occupied;
-
-            assert(!more_than_one(discovered));
-            if (discovered)
-            {
-                const Square threatenedSq = lsb(discovered);
-                const Piece  threatenedPc = piece_on(threatenedSq);
-                add_dirty_threat(dts, !putPiece, slider, threatenedPc, sliderSq, threatenedSq);
-            }
-        }
-
-        // Knights with 's' in between threat pieces on the other side
-        // Bishops with 's' in between threat pieces on the other side
-        Bitboard leapers = (unconstrained_attacks_bb<KING>(s) & pieces(KNIGHT))
-                         | (unconstrained_attacks_bb<ADVISOR>(s) & pieces(BISHOP));
-        while (leapers)
-        {
-            Square leaperSq = pop_lsb(leapers);
-            Piece  leaper   = piece_on(leaperSq);
-
-            Bitboard discovered = leaper_pass_bb(leaperSq, s) & occupied;
-
-            assert(type_of(leaper) == KNIGHT ? popcount(discovered) <= 2
-                                             : !more_than_one(discovered));
-            while (discovered)
-            {
-                const Square threatenedSq = pop_lsb(discovered);
-                const Piece  threatenedPc = piece_on(threatenedSq);
-                add_dirty_threat(dts, !putPiece, leaper, threatenedPc, leaperSq, threatenedSq);
-            }
-        }
-    }
-    else
-        incoming_threats |= (rAttacks & pieces(ROOK)) | (cAttacks & pieces(CANNON));
-
-    while (incoming_threats)
-    {
-        Square srcSq = pop_lsb(incoming_threats);
-        Piece  srcPc = piece_on(srcSq);
-
-        assert(srcSq != s);
-        assert(srcPc != NO_PIECE);
-
-        add_dirty_threat(dts, putPiece, srcPc, pc, srcSq, s);
-    }
-}
-
 Key Position::prefetch_key(Move m) const {
     Square from     = m.from_sq();
     Square to       = m.to_sq();
@@ -1245,13 +1070,46 @@ Value Position::detect_chases(int d, int ply) {
 
     Color us = sideToMove, them = ~us;
 
+    // Checks in the cycle (rule_judge has ruled out a side checking on every move). 一将一捉 (KuihuaFish,
+    // 2026-12-10): a side that alternates checks with chases of the same piece loses, as the Chinese Xiangqi
+    // Association's rules count it among the forbidden continuous attacks (the web app's core/repetition.ts
+    // judges games so). The side answering the checks is never at fault for chasing, and a cycle with checks
+    // by both sides is a draw.
+    bool gaveCheck[COLOR_NB] = {false, false};
+    {
+        StateInfo* s = st;
+        for (int i = 0; i < d; ++i, s = s->previous)
+            if (s->checkersBB)
+                gaveCheck[i % 2 == 0 ? them : us] = true;  // the move into st was made by `them`
+    }
+    if (gaveCheck[us] && gaveCheck[them])
+        return VALUE_DRAW;
+    if (gaveCheck[us] || gaveCheck[them])
+    {
+        // The pieces the checking side newly chases with every one of its moves that does not check (as
+        // in the chase detection below: attacked after the move, not before it)
+        Color checker = gaveCheck[us] ? us : them;
+        u16   chase   = 0xFFFF;
+        for (int i = 0; i < d; ++i)
+        {
+            bool byChecker = ~sideToMove == checker && !st->checkersBB;
+            u16  after     = byChecker ? chased(checker) & chase : 0;
+            // a move that neither checks nor chases is allowed (returning early is fine: this is a rollback copy)
+            if (byChecker && !after)
+                return VALUE_DRAW;
+            undo_move(st->move, st->capturedPiece);
+            st = st->previous;
+            if (byChecker && !(chase = after & ~chased(checker)))
+                return VALUE_DRAW;
+        }
+        return checker == us ? mated_in(ply) : mate_in(ply);
+    }
+
     // Rollback until we reached st - d
     u16 chase[COLOR_NB] = {0xFFFF, 0xFFFF};
     for (int i = 0; i < d; ++i)
     {
-        if (st->checkersBB)
-            return VALUE_DRAW;
-        else if (!chase[~sideToMove])
+        if (!chase[~sideToMove])
         {
             if (!chase[sideToMove])
                 break;
diff --git a/src/position.h b/src/position.h
index 401a1467..3c7c706d 100644
--- a/src/position.h
+++ b/src/position.h
@@ -34,7 +34,6 @@
 #include "attacks.h"
 #include "bitboard.h"
 #include "misc.h"
-#include "nnue/features/half_ka_v2_hm.h"
 #include "types.h"
 
 namespace Stockfish {
@@ -114,7 +113,6 @@ class Position {
     template<PieceType Pt>
     int    count() const;
     Square king_square(Color c) const;
-    u64    mid_encoding(Color c) const;
 
     // Checking
     Bitboard checkers() const;
@@ -178,9 +176,9 @@ class Position {
 
     StateInfo* state() const;
 
-    void put_piece(Piece pc, Square s, DirtyThreats* const dts = nullptr);
-    void remove_piece(Square s, DirtyThreats* const dts = nullptr);
-    void swap_piece(Square s, Piece pc, DirtyThreats* const dts = nullptr);
+    void put_piece(Piece pc, Square s);
+    void remove_piece(Square s);
+    void swap_piece(Square s, Piece pc);
 
    private:
     // Initialization helpers (used while setting up a position)
@@ -188,9 +186,7 @@ class Position {
     void set_check_info() const;
 
     // Other helpers
-    template<bool ComputeRay = true>
-    void update_piece_threats(Piece pc, bool putPiece, Square s, DirtyThreats* const dts);
-    void move_piece(Square from, Square to, DirtyThreats* const dts = nullptr);
+    void move_piece(Square from, Square to);
     std::pair<Piece, int> do_move(Move m);
     void                  undo_move(Move m, Piece captured, int id = 0);
     Value                 detect_chases(int d, int ply = 0);
@@ -204,7 +200,6 @@ class Position {
     std::array<Bitboard, COLOR_NB>      byColorBB;
 
     int        pieceCount[PIECE_NB];
-    u64        midEncoding[COLOR_NB];
     StateInfo* st;
     int        gamePly;
     Color      sideToMove;
@@ -261,7 +256,6 @@ inline Square Position::king_square(Color c) const {
     return c == WHITE ? lsb(u64(pieces(KING))) : Square(64 + lsb(u64(pieces(KING) >> 64)));
 }
 
-inline u64 Position::mid_encoding(Color c) const { return midEncoding[c]; }
 
 inline Bitboard Position::attackers_to(Square s) const { return attackers_to(s, pieces()); }
 
@@ -321,71 +315,45 @@ inline bool Position::capture(Move m) const {
 
 inline Piece Position::captured_piece() const { return st->capturedPiece; }
 
-inline void Position::put_piece(Piece pc, Square s, DirtyThreats* const dts) {
+inline void Position::put_piece(Piece pc, Square s) {
 
     board[s] = pc;
     byTypeBB[ALL_PIECES] |= byTypeBB[type_of(pc)] |= s;
     byColorBB[color_of(pc)] |= s;
     pieceCount[pc]++;
     pieceCount[make_piece(color_of(pc), ALL_PIECES)]++;
-    midEncoding[color_of(pc)] += Eval::NNUE::Features::HalfKAv2_hm::MidMirrorEncoding[pc][s];
-
-    if (dts)
-        update_piece_threats(pc, true, s, dts);
 }
 
-inline void Position::remove_piece(Square s, DirtyThreats* const dts) {
+inline void Position::remove_piece(Square s) {
 
     Piece pc = board[s];
 
-    if (dts)
-        update_piece_threats(pc, false, s, dts);
-
     byTypeBB[ALL_PIECES] ^= s;
     byTypeBB[type_of(pc)] ^= s;
     byColorBB[color_of(pc)] ^= s;
     board[s] = NO_PIECE;
     pieceCount[pc]--;
     pieceCount[make_piece(color_of(pc), ALL_PIECES)]--;
-    midEncoding[color_of(pc)] -= Eval::NNUE::Features::HalfKAv2_hm::MidMirrorEncoding[pc][s];
 }
 
-inline void Position::move_piece(Square from, Square to, DirtyThreats* const dts) {
+inline void Position::move_piece(Square from, Square to) {
 
     Piece    pc     = board[from];
     Bitboard fromTo = from | to;
 
-    if (dts)
-        update_piece_threats(pc, false, from, dts);
-
     byTypeBB[ALL_PIECES] ^= fromTo;
     byTypeBB[type_of(pc)] ^= fromTo;
     byColorBB[color_of(pc)] ^= fromTo;
     board[from] = NO_PIECE;
     board[to]   = pc;
-    midEncoding[color_of(pc)] -= Eval::NNUE::Features::HalfKAv2_hm::MidMirrorEncoding[pc][from];
-    midEncoding[color_of(pc)] += Eval::NNUE::Features::HalfKAv2_hm::MidMirrorEncoding[pc][to];
-
-    if (dts)
-        update_piece_threats(pc, true, to, dts);
 }
 
-inline void Position::swap_piece(Square s, Piece pc, DirtyThreats* const dts) {
-    Piece old = board[s];
-
+inline void Position::swap_piece(Square s, Piece pc) {
     remove_piece(s);
-
-    if (dts)
-        update_piece_threats<false>(old, false, s, dts);
-
     put_piece(pc, s);
-
-    if (dts)
-        update_piece_threats<false>(pc, true, s, dts);
 }
 
 inline void Position::do_move(Move m, StateInfo& newSt, const TranspositionTable* tt = nullptr) {
-    new (&scratchDirties.dirtyThreats) DirtyThreats;
     do_move(m, newSt, gives_check(m), scratchDirties, tt, nullptr);
 }
 
diff --git a/src/search.cpp b/src/search.cpp
index 0a9d68f9..74e64f32 100644
--- a/src/search.cpp
+++ b/src/search.cpp
@@ -205,8 +205,10 @@ void Search::Worker::start_searching() {
     // the UCI protocol states that we shouldn't print the best move before the
     // GUI sends a "stop" or "ponderhit" command. We therefore simply wait here
     // until the GUI sends one of those commands.
+#ifndef SINGLE_THREAD
     while (!threads.stop && (main_manager()->ponder || limits.infinite))
     {}
+#endif
 
     // Stop the threads if not already stopped (also raise the stop if "ponderhit"
     // just reset threads.ponder).
diff --git a/src/thread.cpp b/src/thread.cpp
index 834a0d4f..68809fbe 100644
--- a/src/thread.cpp
+++ b/src/thread.cpp
@@ -43,6 +43,42 @@
 
 namespace Stockfish {
 
+#ifdef SINGLE_THREAD
+// Single-threaded build (WebAssembly without SharedArrayBuffer): every job,
+// the search included, runs synchronously on the calling thread.
+Thread::Thread(Search::SharedState&                    sharedState,
+               std::unique_ptr<Search::ISearchManager> sm,
+               usize                                   n,
+               usize                                   numaN,
+               usize                                   totalNumaCount,
+               OptionalThreadToNumaNodeBinder          binder) :
+    idx(n),
+    idxInNuma(numaN),
+    totalNuma(totalNumaCount),
+    nthreads(sharedState.options["Threads"]) {
+    searching             = false;
+    this->numaAccessToken = binder();
+    this->worker          = make_unique_large_page<Search::Worker>(
+      sharedState, std::move(sm), n, idxInNuma, totalNuma, this->numaAccessToken);
+}
+Thread::~Thread() {}
+void Thread::start_searching() {
+    assert(worker != nullptr);
+    run_custom_job([this]() { worker->start_searching(); });
+}
+void Thread::clear_worker() {
+    assert(worker != nullptr);
+    run_custom_job([this]() { worker->clear(); });
+}
+void Thread::wait_for_search_finished() {}
+void Thread::run_custom_job(std::function<void()> f) {
+    searching = true;
+    f();
+    searching = false;
+}
+void Thread::ensure_network_replicated() { worker->ensure_network_replicated(); }
+void Thread::idle_loop() {}
+#else
 // Constructor launches the thread and waits until it goes to sleep
 // in idle_loop(). Note that 'searching' and 'exit' should be already set.
 Thread::Thread(Search::SharedState&                    sharedState,
@@ -146,6 +182,8 @@ void Thread::idle_loop() {
     }
 }
 
+#endif
+
 Search::SearchManager* ThreadPool::main_manager() { return main_thread()->worker->main_manager(); }
 
 u64 ThreadPool::nodes_searched() const { return accumulate(&Search::Worker::nodes); }
diff --git a/src/thread.h b/src/thread.h
index b0d0be57..9405dd8b 100644
--- a/src/thread.h
+++ b/src/thread.h
@@ -101,7 +101,9 @@ class Thread {
     std::condition_variable   cv;
     usize                     idx, idxInNuma, totalNuma, nthreads;
     bool                      exit = false, searching = true;  // Set before starting std::thread
+#ifndef SINGLE_THREAD
     NativeThread              stdThread;
+#endif
     NumaReplicatedAccessToken numaAccessToken;
 };
 
diff --git a/src/types.h b/src/types.h
index c5694a3c..e95fddfb 100644
--- a/src/types.h
+++ b/src/types.h
@@ -294,37 +294,10 @@ struct DirtyPiece {
     // if remove_sq is SQ_NONE, remove_pc is allowed to be uninitialized
     Square remove_sq;
     Piece  remove_pc;
-
-    bool requires_refresh[2];
-};
-
-// Keep track of what threats change on the board (used by NNUE)
-struct DirtyThreat {
-    DirtyThreat() { /* don't initialize data */ }
-    DirtyThreat(Piece pc, Piece threatened_pc, Square pc_sq, Square threatened_sq, bool add) {
-        data =
-          (u32(add) << 31) | (pc << 20) | (threatened_pc << 16) | (threatened_sq << 8) | (pc_sq);
-    }
-
-    Piece  pc() const { return static_cast<Piece>(data >> 20 & 0xf); }
-    Piece  threatened_pc() const { return static_cast<Piece>(data >> 16 & 0xf); }
-    Square threatened_sq() const { return static_cast<Square>(data >> 8 & 0xff); }
-    Square pc_sq() const { return static_cast<Square>(data & 0xff); }
-    bool   add() const { return data >> 31; }
-
-   private:
-    u32 data;
-};
-
-using DirtyThreatList = ValueList<DirtyThreat, 64>;
-
-struct DirtyThreats {
-    DirtyThreatList list;
 };
 
 struct Dirties {
-    DirtyPiece   dirtyPiece;
-    DirtyThreats dirtyThreats;
+    DirtyPiece dirtyPiece;
 };
 
     #define ENABLE_INCR_OPERATORS_ON(T) \
diff --git a/src/uci.cpp b/src/uci.cpp
index 1cc837c7..d6ebd4f9 100644
--- a/src/uci.cpp
+++ b/src/uci.cpp
@@ -42,6 +42,10 @@
 #include "types.h"
 #include "ucioption.h"
 
+#ifdef __EMSCRIPTEN__
+    #include "emscripten/utils.h"
+#endif
+
 namespace Stockfish {
 
 using Time = std::chrono::steady_clock;
@@ -100,9 +104,14 @@ void UCIEngine::loop() {
 
     do
     {
+#ifdef __EMSCRIPTEN__
+        // WebAssembly: wait (Asyncify) for the next command posted from JavaScript
+        emscripten_utils_getline(cmd);
+#else
         if (cli.argc == 1
             && !getline(std::cin, cmd))  // Wait for an input or an end-of-file (EOF) indication
             cmd = "quit";
+#endif
 
         currentCmd = cmd;
         std::istringstream is(cmd);
@@ -160,6 +169,15 @@ void UCIEngine::loop() {
             sync_cout << engine.visualize() << sync_endl;
         else if (token == "eval")
             engine.trace_eval();
+        else if (token == "nnparity")
+        {
+            // Debug: nnparity <seed> <count> <outfile>
+            u64         seed  = 1;
+            int         count = 1000;
+            std::string outPath;
+            is >> seed >> count >> outPath;
+            engine.nn_parity(seed, count, outPath);
+        }
         else if (token == "compiler")
             sync_cout << compiler_info() << sync_endl;
         else if (token == "export_net")
```

## 多线程版（`kuihuafish-mt.js` / `kuihuafish-mt.wasm`，单机版用，2026-12-03）

同一份源码（上面的补丁）用 `build-wasm-mt.sh` 编译：不定义 `SINGLE_THREAD`、加 `-pthread`，线程池大小由页面传入；编出的胶水 JS 把 `var pthreadMainJs=_scriptName` 改成 `var pthreadMainJs=Module["pthreadMainJs"]||_scriptName`（线程 worker 加载引擎自己的脚本）。编译脚本和说明见网页项目的 `engine-src/mt/`（`kuihuafish-build-wasm-mt.sh`、`BUILD.md`）。
