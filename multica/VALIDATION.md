# 候选验证记录

日期：2026-11-05。基线为0b96778911b2f323558d76c98e373fe73b12f46a，发布目标为xuzhonglin12138/rainskills的multica-skills分支。

- 线上基线：只读导出八项Skills，七项基础Skill与基线逐文件一致；主编排Skill2.3.0来源及文件哈希保存在baseline.json。
- 候选：主编排Skill2.4.0；manifest.json覆盖原八个Skill ID和实际候选路径，所有文件SHA256匹配。未移除原Skill文件。
- npm test：退出码0，725项Node测试通过；配套Python、Shell、浏览器授权模拟、安装器TTY、安全退出及npx PTY检查全部通过。
- npm pack --dry-run --json：prepack的版本、运行契约、共享契约和市场包生成检查全部通过；包版本保持0.1.50，391个包文件。Multica专用目录有意不进入官方npm包，不执行npm publish。
- Markdown：八项候选Skills的相对链接全部解析通过；入口及引用预算、渐进加载等检查包含在完整套件中。额外的主编排Skill通过分发清单和链接静态检查，不宣称已有线上性能评测。
- 范围：bin、contracts、scripts、install.sh、package.json、package-lock.json和dsh相对运行修复基线无差异。本轮新增修改仅Skill Markdown及multica分发/审阅元数据。
- 工作树差异检查：git diff --check通过。

## 候选验证时尚未执行（同步前记录）

没有更新Multica Skill、Agent、项目资源或运行时；没有重装执行机、修改鉴权、部署应用或创建线上评测任务。token降低幅度尚未经真实任务验证。后续须用户明确下令，才可按README同步固定commit并回读验证。

2026-11-05用户随后明确授权同步，线上文件回读结果见[部署记录](deployments/c0e24b3.json)；本记录的725项测试对应完全相同的Skill内容。没有启动应用或模型性能评测任务。
