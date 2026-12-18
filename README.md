# Loopmallow 糖拍

**想留一口气的地方，连空拍也能锁住。**

[打开音乐工作站 ↗](https://lihuad421.github.io/loopmallow/)　·　[产品决策与盲听实验](./PRODUCT.md)　·　[模型卡与复现方法](./MODEL.md)　·　[MIT](./LICENSE)

A local, playable music studio with its own masked Transformer. Protect notes and rests, audition three variations alongside the original, then keep individual edits. No model server or API key.

[![糖拍界面预览，戴耳机的粉色兔子、音频波形、六声部音序器和灵感补写面板](./preview.svg)](https://lihuad421.github.io/loopmallow/)

## 给《蜜桃汽水》加一点变化

1. 按空格听原稿。选「锁定」，在主音一行锁住一个**空白格**。把改写范围留在本小节，只开放贝斯、和弦、主音。
2. 点「生成 3 个版本」。原稿会混入四张试听卡里。试听时隐藏波形和改动数，用均方根近似匹配响度。可以把原稿选成最喜欢的一段。
3. 点「揭晓版本」，打开任一变奏。听一遍，取消一两处改动，再听一遍。点击某行右侧的放大镜，查看模型在该轮给出的概率，以及遮住某一声部后的变化。
4. 只「采纳所选」。到「编排」重排或重复 A–D，导出立体声 WAV、MIDI 或工程 JSON。想让别人复算这次建议，在盲听室下载复盘包。

**试一个反例**　把允许改写的格子全部锁住。工具会请你重新选范围。缩到一个空拍时，出现相同版本或完全不改也很正常。

## 工作台里有哪些部件

| 部件 | 可操作内容 |
| --- | --- |
| 音序器 | 四小节，每小节 16 步。底鼓、军鼓、踩镲、贝斯、和弦与主音共 384 格。写入、改音高或力度、范围选择、锁定、撤销 |
| MIDI 转换 | 读取本地 4/4 拍 SMF 0 或 1，选取连续四小节，分配乐器，试听量化结果，查看折叠或舍弃情况，可锁住导入的发声格 |
| 本地模型 | 53,768 参数，权重按张量存为 int8。六轮以内补写，按格数设硬上限。种子和模型版本可追溯 |
| 盲听室 | 原稿混排、个人偏好、重复候选提示、逐格试听与采纳、遮挡分析、复盘重算 |
| 编排与合成 | 四个基础小节自由编排为 1–16 小节，独奏、静音、混音、摇摆、节拍器，导出 44.1 kHz 双声道 16 位 WAV 或多轨 MIDI |

工程和复盘均在当前页面内，**刷新前请下载**。应用本身不把乐谱交给远端推理服务。复盘包包含完整原稿、生成设置、三份候选，还可能包含个人选择，请确认内容后再分享。

## 一个可以核验的结果

[训练器](./train.py) 用 [自写乐句生成器](./composer.py) 产生 24,576 个两小节乐句。用不同随机种子产生的 384 条同分布合成乐句上，共遮挡 33,214 格。只看真实有音符的被遮挡格，按曲风、步位、声部统计的频率基线命中 **27.19%**，发布的量化模型命中 **50.05%**。这是合成语法的重建结果，听感和真实创作价值还需要听众验证。

[约束回归](./evaluate.js) 在 4 种曲风、32 套配置下共生成 96 份候选，累计 769 处改动。锁定格变化、越出范围和超限均为 0。也出现了 4 对重复候选、1 份原样保留的候选。**三个采样策略不保证得到三种不同的音乐。**

## 本地运行与复算

浏览器应用和命令行不需要安装运行时依赖。使用 Node.js 22 或更新版本，执行 `node serve.js` 后打开 [127.0.0.1:8812](http://127.0.0.1:8812/)。也可用 `node serve.js 9022` 指定空闲端口。

```sh
node --test
node cli.js evaluate
node cli.js sample --style 0 --out song.json
node cli.js suggest --in song.json --lanes 3,4,5 --first 0 --end 16 --budget 45 --seed 7482 --out session.json
node cli.js verify --in session.json
node cli.js inspect --in session.json --take 0 --index 0
node cli.js commit --in session.json --take 2 --out mix.json
node cli.js render --in mix.json --out mix.wav
node cli.js render --in mix.json --out mix.mid
```

示例保持第一小节的初始锁定，三份建议各改 6、8、11 格，最多允许 22 格。索引从 0 起，`--end` 不含末端。导入 MIDI 的 `--start` 小节号从 1 起。命令不覆盖既有文件。训练、权重独立复算和素材重绘见 [模型卡](./MODEL.md)。

## 创作与授权

音色来自 [程序合成器](./sound.js)，图标在 [icons.js](./icons.js)，耳机兔与四个小挂件由 [C++ 隐式曲面渲染器](./toy.cpp) 绘制。预览图使用实际合成波形与这些素材排版。项目由 AI 辅助开发，训练过程未使用外部歌曲库、现成模型权重或第三方音色包。

仓库中的程序、参数、演示内容与美术采用 [MIT](./LICENSE)。导入的乐谱和其他外部内容仍受各自权利约束。模型可能产生与已有音乐相似的短句，不提供作品独创性检测。
