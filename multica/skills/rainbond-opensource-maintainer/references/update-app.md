# 维护既有条目

先按 [task-context.md](task-context.md) 核实当前 Console 与 scope-bindings.json；旧档案的源应用、组件和快照不得直接用作新平台对象。

1. 从 apps/<app>.json 定位官方上游、制作锚点和本次市场身份。现有配置顶层可能为企业商店，开源市场核对 community_store 或 maintenance.markets 的匹配项；顶层确实指向本次市场时才使用顶层身份。不要为只有一个市场的新记录虚构第二个商店段。
2. 同时回读市场实际版本、源快照和当前部署版本。最近快照不能替代最近成功发布版本。
3. 阅读已发布版本到候选稳定版之间的官方更新和升级说明；尊重 upstream.hold，不自动追 prerelease 或跨越已暂停版本线。
4. 只调整需要跟随的组件；数据库、代理、runner、plugin 等按其自身版本规则处理。审查 service_key/service_share_uuid、依赖、卷和密钥的连续性。
5. 对新版本做核心业务验证；对明确的旧版验证实例检查数据、配置、密钥和迁移结果。全新安装与旧版升级分别出结果，快照回滚不等于数据库回滚。
6. 发布请求必须带本次已核实的既有 store_app_id。找不到原条目时恢复查询或报告具体阻塞，禁止默认新建替代条目。
7. 回读同一条目的新版本与可安装性（公开上架只记能力缺口，不计入整体交付验收），更新 maintenance.markets 的 last_published_version、snapshot、Issue 和证据。无新版本时只记录无更新。

旧实例升级按当前受支持的预览、执行与记录回读流程处理；template-installer 不负责升级，不凭 rainbond_upgrade_app 名称猜测用途。

依据：既有 apps/*.json、docs/app-market-sop.md 的同条目追加版本原则，以及 Rainskills 的模板安装/版本/交付边界。遗留 version_follow.py 采用旧 MCP HTTP，不作为新 CLI Agent 的透明执行层。


资源生命周期按 [resource-lifecycle.md](resource-lifecycle.md) 执行：市场重装核心业务验收通过后删除本任务临时验证应用及独占测试资源，停止制作应用并保留其身份、数据卷、配置、密钥、快照和市场条目；后续更新先启动原制作应用，完成后再次收尾。仅部署供用户使用的实例不自动停删；等待公开上架也不应遗留已验证的运行实例。
