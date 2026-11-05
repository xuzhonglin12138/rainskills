# Multica Skills 分发分支

本目录与仓库根目录指定的七个基础Skills共同构成Multica“开源应用维护员”的八项技能分发源。目标仓库为xuzhonglin12138/rainskills，分支multica-skills。当前八项Skill内容已按用户明确命令从c0e24b3同步，见[部署记录](deployments/c0e24b3.json)。自动部署保持关闭，后续候选仍需用户明确命令才同步。

## 来源与目录

- 七个基础Skill保留原顶层路径，CLI及运行修复基线为0b96778911b2f323558d76c98e373fe73b12f46a。该提交包含持续等待和验证能力恢复修复；fork主线是它的祖先。
- 主编排Skill位于[skills/rainbond-opensource-maintainer](skills/rainbond-opensource-maintainer/SKILL.md)，从线上2.3.0完整导入，保留公开上架排除项、资源收尾、环境绑定和归档规则，再增加2.4.0执行效率规则。
- [baseline.json](baseline.json)保存只读捕获的八个Skill ID、来源与原文件哈希；它描述线上捕获时的版本，不随候选编辑改写。
- [manifest.json](manifest.json)列出候选文件路径、SHA256和变化。只有根目录列明的七项与本目录主Skill参与本轮同步；不调整其他产品技能。
- goodrain/rainbond-market-ops继续保存环境配置、应用档案、知识和交付证据。岗位流程以实际注入Skill为准，避免用运营仓库历史Skill副本覆盖新版本；本次不修改该运营仓库。

## 修改范围

仅修改Skill入口与参考Markdown，并增加本目录分发/审阅元数据。bin、contracts、scripts、installer、npm版本、平台代码和命令权限保持基线原样。已有snapshot/健康概览可按各Skill Gate使用；开源部署Skill未开放batch/recipe/poll，不能通过本分支文字宣称支持。

本目录不加入npm files，不改变官方安装器或发布物。基础包的npm pack验证只证明原产品包仍可构建；Multica专用主Skill通过此Git分支分发，不声称npm安装会包含它。不要执行npm publish。

## 用户下令后的同步流程

1. 将远端multica-skills解析为准确commit，核对manifest文件哈希和实际差异；先保存线上八项的当时快照。若线上已变动，比较后再同步，不能盲目覆盖。
2. 按manifest映射原Skill ID，原位更新内容与引用文件，保留ID、绑定、Agent访问范围、dsh运行时和业务权限。不新建重复技能。
3. 为主Skill及需要来源说明的副本生成SOURCE.json，固定本候选仓库URL、准确commit、目录和文件哈希；不能继续把新候选标成旧运营仓库来源。
4. 逐文件回读核对；必要时在不扩大权限的前提下同步注入来源，并检查下一次实际运行得到新版本。来源相同不等于内容已同步。
5. 以同类任务验证真实交付、调用轮数与上下文增长，随后记录实际部署commit。基线与候选是不同状态，未执行以上步骤前不得称为线上一致。

初始候选验证和推送阶段未执行上述同步步骤；2026-11-05用户明确下令后已执行原位同步，186个候选文件及8个SOURCE.json回读一致，Agent、绑定及dsh运行时未改变，未创建运行中的验证任务。后续审计提交只更新分发元数据，实际Skill源commit保持c0e24b3。任何正在运行的任务继续使用其已固定的执行基线。

后续候选的三方比较应使用最近部署记录所指commit的manifest作为线上内容预期；baseline.json仅保留最初只读捕获，不能永远当作最新线上基线。

## RAIN-67 纠正版本 2.5.0

2026-11-05 按用户明确命令，将源提交 `82460db98ea60b125e7bee958776be8a6e1db95c` 的内容原位同步至八项工作区 Skill，逐文件回读通过，并为维护员 Instructions 追加每轮读取当前任务与交付完整性门槛的要求。Agent 的绑定、运行时、模型、权限和并发保持原值。见[本次部署记录](deployments/82460db.json)。本次不修改执行机安装包或平台代码；新任务必须另外验证实际注入版本和首批动作。用户要求旧错误数据删除后按新任务从实时环境制作，不复用旧验收结论。
