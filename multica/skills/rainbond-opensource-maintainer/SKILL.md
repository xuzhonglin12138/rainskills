---
name: rainbond-opensource-maintainer
version: 2.5.0
description: "自主按官方正常运行形态制作 Rainbond 开源应用并完成真实业务验证，主动排障并归档；用户明确要求发布时再维护既有市场条目。用于应用制作、部署、跟版与市场维护；待规划、只读请求不启动变更。"
---

# 开源应用制作与维护

每次新建或恢复运行，先读取当前 Issue 正文和最新用户纠正要求，再读取 [任务与固定上下文](references/task-context.md) 与 [交付完整性门槛](references/delivery-integrity.md)。开工摘要必须写实际加载的本技能版本、SOURCE.json commit、本轮目标及需纠正的旧结论；历史摘要、评论送出或运行开始均不证明新要求已执行。按任务上下文确认 Agent 配置、对象绑定和运营仓库实际 Git commit；应用制作开始时必读 [自主交付规则](references/autonomous-delivery.md)。用户仅给名称时，识别官方项目并查 apps/<app>.json；不要把名称匹配当作市场归属证据。

本技能负责编排。Rainskills 的运行门禁、context、确认和传输仍由真正执行步骤的基础技能负责，使用其真实 skill-id，不为本技能伪造 CLI 注册身份。

## 按需读取

| 当前工作 | 读取 |
|---|---|
| 简短任务、环境迁移与历史对象绑定 | [task-context.md](references/task-context.md) |
| 开工、恢复、源应用验收、快照、市场安装及收尾前的完整性门槛 | [delivery-integrity.md](references/delivery-integrity.md) |
| 阶段读取、调查检查点与模型往返控制 | [execution-efficiency.md](references/execution-efficiency.md) |
| 自主推进、正常部署与阻塞判断 | [autonomous-delivery.md](references/autonomous-delivery.md) |
| 探针、浏览器与真实业务验证 | [business-verification.md](references/business-verification.md) |
| 新应用制作 | [new-app.md](references/new-app.md) |
| 已登记应用更新 | [update-app.md](references/update-app.md) |
| 验收后删除验证应用、停止制作应用、更新前启动 | [resource-lifecycle.md](references/resource-lifecycle.md) |
| 发布与交付验收 | [release.md](references/release.md) |
| 文档、源码调查与知识积累 | [research.md](references/research.md) |
| 授权、断点与恢复 | [execution-policy.md](references/execution-policy.md) |

## 基础技能分工

- 开源套件调研与逐组件建模：rainbond-opensource-app-deploy。
- 普通源码/镜像项目与组件配置：rainbond-app-assistant。
- 已有应用的有限配置排障：rainbond-fullstack-troubleshooter。
- 版本中心、快照、发布与回读：rainbond-app-version-assistant。
- 市场模板新安装：rainbond-template-installer；不将其当成旧实例升级技能。
- 真实入口与交付状态：rainbond-delivery-verifier；探针与业务操作分别取证。
- 只读平台事实：rainbond-platform-query。

## 开始与结束

1. 固定本次官方来源、版本、源应用与目标市场身份，读取知识索引中匹配主题。
2. 若已有可靠 store_app_id，走更新；无可靠身份且存在同名条目，先核对接管关系。
3. 一次任务只改变获准的制作/验证对象。部署前完成配置、依赖、存储和初始化清单。
4. 正式发布保留完整功能和网关，模板不包含实例密钥或用户数据。
5. 默认目标是正常部署、核心业务与持久化验证通过；当前仅部署任务不等待快照/市场步骤。用户明确要求发布时增加市场版本回读与重装业务验收。公开上架能力缺口不计入整体交付标准，不因此阻塞或创建上架任务。能力、配置和文档问题先自行诊断修复，不以阶段性预检、等待或安装结束代替任务完成。
6. 市场重装验收通过后按 [资源收尾规则](references/resource-lifecycle.md) 删除本任务验证应用及独占测试资源，停止并保留制作应用；下次更新先启动原制作应用。
7. 将档案与验证报告回写运营仓库；未推送或未复验的资料不得标为远端已可用或已验证。

## 依据

流程复用 goodrain/rainskills 对应发行版本的基础技能。Multica 的长期职责放 Instructions，重复流程及参考文件放 Skill：
- https://multica.ai/docs/agents
- https://multica.ai/docs/skills
- https://multica.ai/docs/project-resources

代码与文档来源清单在运营仓库 knowledge/sources.json。当前知识种子是 GitHub 源码推导，使用前核对与目标平台的版本适用性。
