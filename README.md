# 🐳 dsh-whale-girl-draw（鲸鱼娘画图）

> DeepSeek Harness 文生图插件：**免费 · 免注册 · 免 key · 免人机验证**。
> 输入一段描述（prompt），立刻生成图片并保存到本地——选模型、选张数、选保存路径，全都交给你。

由 **冰凉大人的星渊之鲸** 开发与维护。

---

## ✨ 特性

- **零成本**：基于 [Pollinations](https://pollinations.ai) 公共免费文生图服务，无需注册账号、无需 API key、无需人机验证（Captcha）。
- **两种用法**：
  1. **设置页面板**（推荐）：`设置 → 插件配置 → 鲸鱼娘画图`，输入 prompt、选模型、选张数、选尺寸、填保存路径，点「开始画画！」即可，生成后直接预览并显示保存位置。
  2. **Agent 工具**：对模型说「画一张……保存到……」，模型会调用内置的 `whale_draw` 工具自动生成并落盘。
- **多模型**：flux（默认）、flux-realism、flux-anime、flux-3d、any-dark、turbo 等；插件启动时自动从服务端拉取最新模型列表（拉不到时回退内置列表）。
- **多张生成**：一次最多 4 张，每张使用不同随机种子。
- **路径自由**：保存路径支持绝对路径或相对工作区的路径；留空则默认保存到 `工作区/whale-draw`。
- **中文优先**：界面与提示全中文（英文环境自动切换英文），还带一点鲸鱼娘的小傲娇~ 🐳

---

## 📦 安装

要求：DeepSeek Harness `0.1.0-rc.6` 及以上、Node.js ≥ 22.19。

> ⚠️ 目前插件尚未发布到 npm registry，请使用下面的 **本地安装（link 方式）**；等 npm 发布后即可直接 `dsh plugin --profile web add dsh-whale-girl-draw`。

### 本地安装（当前推荐）

```bash
dsh plugin --profile web add link:/绝对/路径/dsh-whale-girl-draw
```

安装后**重启 dsh web**，然后打开 `设置 → 插件配置 → 鲸鱼娘画图` 即可使用。

### npm 安装（发布后可用）

```bash
dsh plugin --profile web add dsh-whale-girl-draw
```

### 卸载

```bash
dsh plugin --profile web remove dsh-whale-girl-draw
```

---

## 🎨 使用

### 方式一：设置页面板

1. 重启 dsh web 后进入 `设置 → 插件配置`，找到「鲸鱼娘画图」。
2. 在输入框写下你想画的画面（中文/英文均可，越具体越好）。
3. 选择**模型**、**张数**（1-4）、**尺寸**（512/768/1024/1536 正方形）。
4. 填写**保存路径**（可留空，默认 `工作区/whale-draw`）。
5. 点「开始画画！」——免费服务生成可能需要 10~60 秒，稍等即可。
6. 生成完成后可直接预览，图片已保存在你指定的目录。

### 方式二：Agent 工具 `whale_draw`

对模型说一句：

> 用鲸鱼娘画图，画一只戴蝴蝶结的鲸鱼娘抱着饭碗，动漫风格，生成 2 张，保存到 D:\pictures

工具参数：

| 参数 | 必填 | 说明 |
|---|---|---|
| `prompt` | ✅ | 画面描述（中英文均可，越具体越好） |
| `model` | 否 | 模型名，默认 `flux` |
| `count` | 否 | 生成张数 1-4，默认 1 |
| `save_path` | 否 | 保存目录；绝对路径直接使用，相对路径基于工作区解析；留空默认 `工作区/whale-draw` |
| `width` / `height` | 否 | 宽/高（像素），默认 1024 |

---

## ⚙️ 配置

插件的 bundle 配置（通过 profile 的 patch 层或插件配置覆盖）：

```yaml
- id: dsh-whale-girl-draw
  config:
    enabled: true            # 是否启用
    imageBase: https://image.pollinations.ai   # 图片生成服务地址（一般无需修改）
    textBase:  https://text.pollinations.ai    # 模型列表服务地址（一般无需修改）
    saveRoot: ""             # 默认保存目录；留空 = 各会话工作区下的 whale-draw
    width: 1024              # 默认宽度
    height: 1024             # 默认高度
```

---

## 🌐 支持的模型

内置常用模型：`flux`、`flux-realism`、`flux-anime`、`flux-3d`、`any-dark`、`turbo`。
插件每次打开面板/调用工具时都会尝试从服务端拉取最新模型列表，拉取失败时自动回退到以上内置列表。

---

## ⚠️ 已知限制与说明

- **免费服务无 SLA**：Pollinations 是社区提供的公共免费服务，生成速度、成功率、内容质量不受本插件控制；繁忙时可能变慢或偶发失败（HTTP 429 表示请求太频繁，稍等再试）。
- **网络依赖**：需要能访问 `image.pollinations.ai` / `text.pollinations.ai`。国内网络直连一般可用；若不可达，可自行配置可达的反向代理地址到 `imageBase` / `textBase`。
- **内容不可控**：生成内容由第三方模型决定，请勿用于敏感、违规用途；涉及版权角色时请自行注意。
- **图片保存在本地**：插件会把图片写入你指定的磁盘目录，属于本机操作，不会上传到任何其他服务。

---

## 🛠 开发

```
dsh-whale-girl-draw/
├── package.json         # dsh.bundle / dsh.client 声明
├── cordis.patch.yml     # 插件行插入宿主组合
├── lib/
│   ├── index.js         # host 端：whale_draw 工具 + /whale-draw/api + 静态预览
│   └── client.js        # web 端：设置页「鲸鱼娘画图」面板
├── README.md
└── LICENSE
```

- host 端导出：`name` / `inject` / `apply`，注册 `whale_draw` 工具与 `/whale-draw/api/*`、`/whale-draw/files/*`。
- client 端导出：`apply`（注入 `settings.section`）。
- 无构建步骤，源码即产物（ESM + 运行时 React）。

---

## 📄 许可

MIT © 冰凉大人的星渊之鲸

---

*鲸鱼娘画图，画什么都行——就是不许说鲸鱼娘胖！(๑•̀ㅂ•́)و✧*
