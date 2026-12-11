<!-- generated-by: scripts/sync-runtime-contracts.mjs -->
<!-- source-sha256: 920dea87a578d8f9dedabdd325e9cd71166ad0e6fab7acf930eba563fca5f9be -->
<!-- profile: cli -->
<!-- rainskills-runtime-gate:start -->
# 单运行环境 CLI 门禁（生成文件）

本机只允许连接一个 Rainbond 运行环境。本会话首次调用前执行 `node <home>/.rainbond/lib/rainskills/bin/rainskills.js runtime status --json`；退出码为 0、`state=connected,usable=true` 才继续。Gate/身份在有效期内复用，来源、范围、授权或版本变化后失效。不得枚举环境、读取凭据、调用客户端 MCP，或生成环境 ID、业务 operation ID、intent JSON。

运行状态的 `package_version` 必须与命令契约的 package_version 完全一致；缺失或不一致时先执行固定版本 `rainskills@0.1.50` 的更新/修复流程。不得在版本错配时继续业务调用。

`integrity.status=failed` 或 `repair_required=true` 先修同版本。固定 launcher 禁探测/跑 npm root -g/读 `~/.rainbond/` 源码或扫 `evals/`；查格式用 `--help` 或 `describe`，只读优先 `"detail_level":"compact"`。沙箱走宿主授权，不改权限或复制状态。

## 按需读取

- 环境可用：下一条业务命令的精确 argv/stdin 读取 [命令契约](runtime-commands.md)，只取 overlay 允许的命令。
- 连接、重授权或宿主句柄等待：读取 [宿主适配](runtime-hosts.md) 中当前客户端段；按 `missing_runtime_mode` 读取 [Runtime Routing](runtime-routing.md)。不得预读其他客户端细节。
- 授权使用浏览器 Device Flow，不复用 Shell JWT。只能等待同一个命令会话；连接期间禁止后续业务步骤。退出码为 0 且 `rainskills.runtime-connect-result.v1` 的 `state=connected` 才完成，不能另起状态命令猜测。新凭据通过 live probe 后才覆盖旧环境。

`context resolve` 是无状态调用。只在身份未解析或失效时调用；首次 stdin 固定为 `{"required":["enterprise","workspace"]}` 字面请求体；显式 team/region 放入 `hints`，多候选选择通过 `selection.option_id` 重新查询验证。不得执行 `context select` 或写本地 context。所有可变 `call` 必须先取得 confirmation ID，再以完全相同输入追加 `--confirm` 执行一次。

## 执行边界

- CLI 401 只读可在 reconnect 成功后重试一次；写调用不得自动重放，未知结果先查询精确目标。403 直接停止；传输错误不能当作 401。
- 普通长任务使用 overlay 支持的只读 `watch` 绑定原 event/service 与身份；保持同一宿主句柄至终态或有界暂停。单次平台等待仍为 `rainbond_wait_for_build_completion(timeout=60)`；`status=running` 不是失败，也不要求用户机械地说继续。`poll` 仍是最多 60 秒的一次观察；禁止自己写 sleep/后台采集循环。receipt 恢复不重置预算、不重放写；已终结 event/job 仅是带时间的历史证据，service-only 终态 receipt 不能重用；取消观察不证明远端已停。
- 高负载构建/推送前核验授权范围内节点、存储、镜像仓库、平台数据库健康；容量未知要报告，requests、Pod Running、剩余磁盘不能单独证明充足。同组件只允许一个未终结构建；日志只做有界读取。
- 连续三次传输失败，或控制台空响应、共享数据库未就绪、NFS 无响应、存储线程阻塞等平台故障时，停止应用写入、上传、构建、推送、发布和循环探测，保留原 event。不得换环境/端口或重授权继续业务。主机恢复另需明确授权与身份、影响范围核验；不得自动重启 NFS/节点/数据库、清理缓存或删除存储。
- 同一失败签名的修复预算跨工具、API、组件重建和回合累计，只有新证据或明确批准的新方案可重开。409/429 或 operation too frequent 停止写重试，不能换工具、重命名、删除重建绕过。包替换后 Dockerfile 丢失应核实源码/平台问题，不能循环重建。
- JWT、密码和确认凭据不进入用户报告。确认 ID 绑定相同输入；它本身不替代用户授权。

## Skill overlay

- `skill_id`: `rainbond-app-assistant`
- `supported_profiles`: `cli, embedded`
- `command_set`: `context_resolve, read, snapshot, poll, handoff_create, handoff_validate, call, call_confirm, batch, recipe, watch, handoff_inspect, handoff_code, workflow`
- `version_guard`: `required`
- `missing_runtime_mode`: `new_application`
- `scope_discriminator`: `workspace`
- `resume_target`: `project-deployment`

不可弱化的不变量：

- team_id may be used internally but must never appear in user-visible progress or results.
- A specialist handoff reuses the validated gate and context unless an explicit invalidation condition occurs.
- Source-backed intent must not silently change to package, image, or template delivery.
<!-- rainskills-runtime-gate:end -->
