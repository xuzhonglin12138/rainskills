# 首次制作

先按 [task-context.md](task-context.md) 核实当前 Console 与 scope-bindings.json；旧档案的源应用、组件和快照不得直接用作新平台对象。

1. 查应用档案和目标市场事实，核对官方仓库身份；用户明确要求从现有模板安装时转模板安装分支，不冒充自主制作。
2. 用 opensource-app-deploy 的 source-acquisition 获取官方安装资料、Release、Compose/Helm/安装器及固定镜像版本。记录精确 URL、tag/commit 和适用架构。
3. 采用官方正常长期运行拓扑，禁止把开发团队等同体验/测试模式；按 autonomous-delivery.md 处理受保护的密钥配置。形成组件、依赖、端口、连接变量、配置文件、初始化、探针、持久卷、外部入口及资源清单。不能表达的必要语义先给证据和决策项。
4. 在获准制作环境逐组件建模，配置完毕后部署。按实际 Gate 等待和回读，不反复重新创建或部署。
5. 验证真实版本、入口与核心业务，有状态应用检查持久性。HTTP 可达性用 delivery-verifier；浏览器/业务脚本用于独立的核心业务验证。
6. 制作模板时参数化全部秘密副本，检查 inner/connection env、配置文件、sidecar 和独立辅助组件。占位符长度须符合上游要求。同组跨组件一致，不改已有实例的运行密钥来制造模板。
7. 按当前用户目标交付；仅有明确发布授权时按 release.md 发布和验收，登记真实源应用及市场身份。未发布阶段的草稿放 drafts/<app>/，不要把虚构 ID 或不完整记录放入 apps/ 扫描目录。

官方资料链未穷尽前，不要求用户手动提供可自行取得的部署文件。先按 business-verification.md 实测并恢复现有探针与浏览器能力；证实确实缺失后才标注真实缺口，不能仅凭 running/200 通过。

依据：goodrain/rainskills 的 rainbond-opensource-app-deploy、source-acquisition、deployment-workflow 与 rainbond-delivery-verifier。按照 knowledge/sources.json 固定源码版本，按执行机实际发行版加载运行契约。
