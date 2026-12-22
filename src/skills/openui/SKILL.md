---
name: openui
description: Render a rich answer (cards, tables, charts, forms) in the dudu chat by passing an OpenUI program to message_send. Use for comparisons, dashboards, step-by-step guides, or anything the user should click through; plain text stays the default for short answers.
---

# OpenUI 富消息

dudu 的聊天窗口能渲染声明式 UI。要出富消息，就在 `message_send` 里多传一个 `ui` 参数：一段 openui-lang 程序。文本仍然是主路径——`text` 必须能单独读懂，`ui` 只是增强（有些通道只显示文本）。

## 什么时候值得用

- 对比（多方案、多型号、多报价）→ `Table` 或并列 `Card`
- 数据/趋势 → `Chart`
- 步骤、清单、可勾选的计划 → `Pressable` + `$变量` + 按钮
- 让用户选、填、提交 → `Form`、`RadioGroup`、`Slider`、`TextArea` + `Button(@ToAssistant("..."))`
- 一张卡片就够的信息 → 别做，直接写字

## 硬规则（写错会直接报错或白屏）

1. 第一行必须 `root = Col([...])`；所有语句都是 `名字 = 表达式`，一行一条。
2. 参数是**位置参数**，按顺序写，不能写 `gap: 3` 这种带名字的。
3. 除 `root` 外，每个定义过的名字都必须被别人引用，否则会被丢掉（服务端会把它当 warning 提示你）。
4. 字符串用双引号；可选参数从尾部省略。
5. `Image` 只能用这轮对话里出现过的 URL，绝不自己编图片地址——没有就改用 `Icon`、`Badge` 或 `Svg`。
6. 程序控制在 60 行内；`ui` 是给人扫一眼的，不是把整篇文章塞进去。

## 示例

```text
root = Col([title, facts, plan])
title = Title("三天的里斯本", "xl")
facts = Row([Badge("4–6 月最好"), Badge("€120/天", "success")], 2)
plan = Card([Row([Badge("Day 1", "info"), Text("阿尔法玛", "md", null, "semibold")], 2), Text("爬圣若热城堡，中午吃沙丁鱼。", "sm", "muted")], "soft")
```

## 参考文档

`reference/` 下是组件库自己的文档，按组切开，**只读你要用的那几组**（都在本 skill 目录下）：

| 文件 | 内容 |
| --- | --- |
| `reference/syntax.md` | 语法七条，动手前必读（~250 tokens） |
| `reference/types.md` | `Color` / `Radius` / `Length` / `Rules` 的取值范围 |
| `reference/layout.md` | `Col` `Row` `Box` `Grid` `Card` `Carousel` `Popover` `Divider` `Spacer` |
| `reference/text.md` | `Title` `Text` `Caption` `Label` `Badge` `Link` `List` `Markdown` `Quote` `Code` `Math` |
| `reference/inputs.md` | `Button` `Input` `TextArea` `Select` `SegmentedControl` `Slider` `Checkbox` `RadioGroup` `DatePicker` `Timer` `Form` |
| `reference/media.md` | `Image` `Icon` `Table` `Chart` `YouTube` |
| `reference/play.md` | `Flashcard` `Celebration` |
| `reference/drawing.md` | `Svg` 及其图形原语 |
| `reference/functions.md` | 内置函数：`@Each` `@Count` `@Set` `@Includes` `@Toggle` `@Pluck` `@Round` 等（大文件，只查要用的） |
| `reference/actions.md` | `@ToAssistant` / `@OpenUrl`，按钮怎么回话 |
| `reference/rules.md` | 排版层级、留白、最终自查 |

## 报错怎么办

`message_send` 会直接返回结构化错误，例如：

- `[unknown-component] Unknown component "Nope"` → 组件名拼错或不存在，查组件表
- `[type-mismatch] field "/size" expects one of [...] but got "huge"` → 枚举值不在范围，查该组文档
- `[unresolved] these references are used before being defined` → 名字没定义
- `[orphaned] statement "x" is not referenced` → 定义了但没塞进父节点

按提示改一次再发。第二次还不过就放弃 `ui`，只发文本，别让用户等着。

## 按钮回话

按钮不带 action 时等于把标签当消息发回给 Bot。要指定内容用 `@ToAssistant("...")`；要开链接用 `@OpenUrl("https://...")`（只放你确定存在的地址）。用户点按钮产生的是一条普通用户消息，和打字一样。
