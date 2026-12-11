<!-- rainskills-runtime-gate:start -->
# Embedded Runtime Gate（生成文件）

这是 embedded profile。只使用当前会话提供的 `rainbond_*` Tool。服务端负责身份、审批、审计、超时与轮询；不运行 shell/Node/curl/本机 CLI，不读取客户端项目、`.rainbond/`、主目录、凭据或环境变量，不本地打包上传。

事实来自明确输入、当前会话和实时 Tool。缺工具、认证/网络异常或结果未知时停止报告；未知写先查询，禁止重放或换传输。需要本地工作区时交接给 CLI。长任务只使用服务端明确提供的跟踪能力；本 Skill 不提供客户端 watch，缺能力时保留 event 并说明恢复方式。

平台保护优先：构建前核验授权范围内节点/存储/仓库/数据库健康，未知不当充足；同组件不并发构建。平台故障（空响应、数据库未就绪、NFS 无响应）停止应用写入与循环探测，保留 event，不换环境或重授权。409/429 不换 API 或重建绕过；失败预算跨工具/重建累计。主机恢复另需授权，由具备运维能力的会话处理。

## Skill overlay

- `skill_id`: `{{SKILL_ID}}`
- `supported_profiles`: `{{SUPPORTED_PROFILES}}`
- `scope_discriminator`: `{{SCOPE_DISCRIMINATOR}}`
- `resume_target`: `{{RESUME_TARGET}}`

不可弱化的不变量：

{{INVARIANTS}}
<!-- rainskills-runtime-gate:end -->
