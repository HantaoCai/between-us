# 神经网络许可说明（CC0 1.0）

葵花鱼（KuihuaFish，皮卡鱼的修改版，用 Fairy-Stockfish 的中国象棋神经网络做评估）使用的神经网络 `xiangqi-c07e94a5c7cb.nnue`（本站文件名 `xiangqi-net.data`，为同一文件的 gzip 压缩；Fairy-Stockfish 发布的也是这个网络）：

- 来源：Fairy-Stockfish-NNUE 发行版，标签 `xiangqi-c07e94a5c7cb`
  https://github.com/fairy-stockfish/Fairy-Stockfish-NNUE/releases/tag/xiangqi-c07e94a5c7cb
- sha256（未压缩）：`c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11`
- 作者：皮卡鱼开发组（the Pikafish developers）。Fairy-Stockfish 的网络列表 https://fairy-stockfish.github.io/nnue/ 上，xiangqi 一行写的是 “xiangqi-c07e94a5c7cb.nnue | +914 | 2025/10/31 | the Pikafish developers”。
- 许可：CC0 1.0（公有领域贡献）。依据是皮卡鱼官方网络仓库的说明（https://github.com/official-pikafish/Networks ，README.md，2025-11-01 提交 `a238f8d`）原文：

  > However, the weights we train for the xiangqi variant of the Fairy-Stockfish are licensed under CC0 license. Even though they are derived from the Pikafish training data and follow the same training procedure, they are not constrained by this license.

  （其中 “this license” 指同一页上皮卡鱼自带网络 pikafish.nnue 的非商用许可。）CC0 全文：https://creativecommons.org/publicdomain/zero/1.0/legalcode （皮卡鱼的说明链接到 https://github.com/official-stockfish/networks/blob/master/LICENSE ，即 CC0 1.0 全文）。

- 注意：Fairy-Stockfish 网站自己的 CC0 声明（“All networks with a date in 2026 or later are published under CC0 license.”）只覆盖 2026 年及以后的网络，这个网络的日期是 2025/10/31，所以 CC0 的依据是上面皮卡鱼开发组的声明，而不是 Fairy-Stockfish 网站那一句。Fairy-Stockfish-NNUE 仓库本身的 Copying.txt 是 GPL-3.0（针对仓库里的代码与发行包）。
- 训练数据：皮卡鱼说明其网络用 Pika Xiangqi Zero 项目提供的数据训练，该数据以 ODbL 发布（https://www.kaggle.com/datasets/pikacat/px0data ）。
