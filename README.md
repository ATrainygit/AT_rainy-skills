# AT_rainy-skills

一个通用的积木库：把自己真正会用的小 Skill 和完整 Plugin 攒在这里。

## 独立 Skills

| Skill | 作用 |
|---|---|
| [`transcript-organizer`](./transcript-organizer/) | 把逐字稿、课堂笔记、会议记录整理成按「道 / 法 / 术 / 器」分层的整理稿 |

## 完整插件（Plugins）

| Plugin | 作用 |
|---|---|
| [`prd-workbench-kit`](./plugins/prd-workbench-kit/) | 直连本机《需求报告工作台 v1.6.0》的 MCP + 3 阶段 Skill + 4 位独立盲审代理 + 生命周期门禁 Hooks 插件（零第三方依赖） |

## 怎么用

### 独立 Skill
把某个 skill 文件夹整个下载/复制到你的 skills 目录下即可，例如：

```
~/.newmax/skills/transcript-organizer/SKILL.md
```

结构约定：每个 skill 一个文件夹，里面必须有一个 `SKILL.md`，开头用 `name` 和 `description` 说明它是干什么的、什么时候触发。

### 完整插件
进入对应插件子目录（如 [`plugins/prd-workbench-kit`](./plugins/prd-workbench-kit/)）查看安装说明与组件结构。
