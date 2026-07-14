# 三个毛泽东 Persona Skill 的上游组合关系

调研日期：2026-07-11

## 结论

这三个仓库**不是一套需要组合安装或协同调用的 Skill**。它们是围绕同一人物、相近思想材料分别开发的三个**独立替代实现**：各自有自己的安装入口、`SKILL.md`、触发规则和内部资料结构。没有发现任何一个仓库要求安装、调用或读取另外两个仓库。

因此，EchoPersona 列表中出现三次“毛泽东”，来源不是一个上游项目被拆成三个组件，而是项目同时收录了三个不同作者的同题材 Skill。

## EchoPersona 选型结论

EchoPersona 最终只保留 `leezythu/maoxuan-skill@cb6c19d`，本地目录为 `mao-zedong-perspective`。

| 评估项 | `mao-skill` | `maoxuan-skill` | `xinqingnian-maoxuan-skill` |
| --- | --- | --- | --- |
| 名人聊天 Persona 适配度 | 中：命令式工具助手 | **高：直接以人物视角对话** | 中：临时参谋式分析工作流 |
| 在当前 Runtime 中自包含 | 低：完整体验包含 Python 工具层 | **高：核心框架明确自包含** | 高：规则与 references 均在仓库内 |
| 首轮交互负担 | 中：有主命令和子命令 | **低：激活后直接提问** | 高：强制先澄清再分析 |
| 维护成本 | 高：知识、工具、提示和数据目录较大 | **低：一个主 Skill 加六份研究资料** | 中高：大量路由、场景、风险和 HTML 规则 |
| 更合适的产品入口 | 工具/学习系统 | **内置名人 Persona** | 分析 Skill |

不做三方融合，原因不是它们没有可取之处，而是三套入口规则互相冲突：`mao-skill` 以 `/mao` 命令系统组织能力，`maoxuan-skill` 强调人物视角下的直接问答，`xinqingnian-maoxuan-skill` 则明确采用非角色扮演、澄清优先的结构化工作流。把三者写进同一 Persona 会同时增加触发歧义和多仓库衍生版本的来源追踪成本。

### 同题静态走查

使用同一个典型问题检查三份 Skill 的规定响应路径：“小团队资源有限，又遇到强大竞争对手，下一步该怎么选？”这里比较的是上游指令能否在 EchoPersona 当前只传入一个 Persona Skill 路径的条件下形成稳定回答，不是抽样某次模型输出。

- `mao-skill` 会进入 `/mao analyze` 的方法推荐和命令路由，完整设计还包含 Python 工具、概念查询与学习系统；能力最广，但大部分不是好友式连续对话需要的能力。
- `maoxuan-skill` 可以直接从主要矛盾、持久战略、根据地和调查研究等内置模型回答；每个模型同时写了来源、应用和局限，不需要先执行工具或加载外部知识库。
- `xinqingnian-maoxuan-skill` 按硬规则不能直接分析，必须先用固定三段格式澄清目标、事件、人物、尝试和约束，再进入分类、场景、方法和风险路由；对正式分析报告更稳，但作为聊天列表里的“一个人”显得流程过重。

因此，“最好”在这里具体指**最适合 EchoPersona 的内置人物聊天入口**，不是宣称它在所有用途上绝对优于另外两个仓库。若未来提供分析 Skill 市场，`xinqingnian-maoxuan-skill` 仍然是更合适的独立候选，而不是应该融合进人物 Persona 的子模块。

## 上游证据

| 上游仓库 | 独立使用证据 | 产品侧重点 |
| --- | --- | --- |
| [`wwwaapplleecu-source/mao-skill`](https://github.com/wwwaapplleecu-source/mao-skill/tree/b6b3963478289345c20078595fb2d6b66e547302) | README 明确称“整个 `mao-colleague` 项目就是一个完整的毛泽东.skill”，并让用户只克隆本仓库、安装本仓库的 `requirements.txt`。[README L85-L120](https://github.com/wwwaapplleecu-source/mao-skill/blob/b6b3963478289345c20078595fb2d6b66e547302/README.md#L85-L120)；其 Skill 也只安装本仓库。[SKILL.md L201-L222](https://github.com/wwwaapplleecu-source/mao-skill/blob/b6b3963478289345c20078595fb2d6b66e547302/SKILL.md#L201-L222) | 带 Python 工具层的六层认知架构，覆盖命令解析、方法推荐、概念查询和渐进学习。 |
| [`leezythu/maoxuan-skill`](https://github.com/leezythu/maoxuan-skill/tree/cb6c19dd198e65843e8debd1fce9a503eff848d4) | README 的完整安装命令只有 `npx skills add leezythu/maoxuan-skill`。[README L112-L124](https://github.com/leezythu/maoxuan-skill/blob/cb6c19dd198e65843e8debd1fce9a503eff848d4/README.md#L112-L124) README 还明确说明核心框架“自包含，安装后即可使用”；唯一提到的外挂是**可选**的 `weiyinfu/MaoZeDongAnthology` 原文知识库，找不到也能正常运行。[README L140-L159](https://github.com/leezythu/maoxuan-skill/blob/cb6c19dd198e65843e8debd1fce9a503eff848d4/README.md#L140-L159) | 轻量人物视角 Skill，集中提供 7 个心智模型、10 条启发式和表达风格。 |
| [`SamadhiFire/xinqingnian-maoxuan-skill`](https://github.com/SamadhiFire/xinqingnian-maoxuan-skill/tree/90c00bcd955614164f0454f9a29cad79f0bfcc8e) | README 分别给 Claude Code 和 Codex 提供只克隆本仓库的安装命令。[README L348-L381](https://github.com/SamadhiFire/xinqingnian-maoxuan-skill/blob/90c00bcd955614164f0454f9a29cad79f0bfcc8e/README.md#L348-L381) 仓库结构是自己的 `SKILL.md`、`references/`、示例和校验脚本。[README L386-L418](https://github.com/SamadhiFire/xinqingnian-maoxuan-skill/blob/90c00bcd955614164f0454f9a29cad79f0bfcc8e/README.md#L386-L418) Skill 的运行顺序也只引用本仓库的 `references/`。[SKILL.md L18-L26](https://github.com/SamadhiFire/xinqingnian-maoxuan-skill/blob/90c00bcd955614164f0454f9a29cad79f0bfcc8e/SKILL.md#L18-L26)、[L90-L107](https://github.com/SamadhiFire/xinqingnian-maoxuan-skill/blob/90c00bcd955614164f0454f9a29cad79f0bfcc8e/SKILL.md#L90-L107) | 澄清优先的结构化拆局工作流，包含问题分类、场景/方法路由、风险边界及 HTML 报告输出。 |

## 相互引用与依赖审计

对 catalog 固定的三个 commit 做了完整文本树检索，检查了三个仓库名、三个作者名及对应 GitHub URL：

- `mao-skill@b6b3963` 中没有 `leezythu`、`SamadhiFire` 或另外两个仓库名；它的安装依赖只有本仓库 [`requirements.txt`](https://github.com/wwwaapplleecu-source/mao-skill/blob/b6b3963478289345c20078595fb2d6b66e547302/requirements.txt)。
- `maoxuan-skill@cb6c19d` 中没有 `wwwaapplleecu-source`、`SamadhiFire` 或另外两个仓库名；可选知识库是第四个独立仓库 `weiyinfu/MaoZeDongAnthology`，不是本次三个 Skill 之一。
- `xinqingnian-maoxuan-skill@90c00bc` 中没有 `wwwaapplleecu-source`、`leezythu` 或另外两个仓库名；运行文档只在自己的目录内导航。

“没有互相引用”只能说明在上述固定快照中未发现组合关系；结合三份 README 各自完整、互斥的安装说明，可以确定它们的上游设计意图是**单独安装、单独触发**，而不是三件套。

## EchoPersona 本地落地

当前 [`catalog.json`](../../resources/built-in-personas/catalog.json) 只登记：

- `mao-zedong-perspective` → `leezythu/maoxuan-skill@cb6c19d`

另外两个上游快照及其单独许可证已从内置 Persona 资源中移除。应用启动时以 catalog 为现役内置 Persona 成员集合；旧数据库中已经存在的退役内置 Persona 会从启动状态中隐藏，但其会话、消息、备注和运行时会话继续保存在本地，以便未来重新收录时恢复。生成的好友 Persona 不受影响。

## 对产品列表的含义

从上游语义看，三个条目是功能重叠但体验不同的备选实现，不应因为“组合使用”而强制全部保留。EchoPersona 现在只呈现最适合人物聊天的一套；工具系统和分析工作流不再伪装成同名联系人。
