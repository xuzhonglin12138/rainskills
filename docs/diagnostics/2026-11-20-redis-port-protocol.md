# Redis 6379 使用 stream 的三仓诊断

诊断日期为 2026-11-20，时区 Asia/Shanghai。本报告依据本地源码、提交历史、离线复现和已有部署证据；没有重新操作线上组件。

## 结论

这是跨仓库协议契约不一致叠加 Go 核心兼容回归的问题。

1. Console 的端口工具仍将 `stream` 作为具体协议暴露，同时拒绝规范值 `tcp`。本次部署的交接任务也明确指定了 `6379 stream`。
2. Rainskills 根据工具返回的 schema 校验并原样转发，没有把 `tcp` 自动改成 `stream`。
3. Console 和 region 的写入链路没有统一校验、转换协议，`stream` 因而可以被保存。
4. Go 核心在提交 `2b3f1945b` 引入协议白名单后遗漏了历史值 `stream`。worker 得到零个传输协议，生成空 Service 端口，或在多端口 Service 中静默丢失这一项。
5. 本地 `0.1.50` 发布提交没有协议字段移除或兼容修复。现有历史不足以确认用户记忆中的那次修改位于何处，不能断言是修复已发布但安装未生效。

仅删除工具的 `protocol` 字段不能解决本问题。新增/更新处理函数仍要求协议，已有错误数据也不会因此被纠正。

## 核对范围

| 仓库 | 分支 | HEAD | 初始状态 |
| --- | --- | --- | --- |
| rainskills | main | d670ec145d39019939eec305dddeedf8380f2ed5 | 已有 19 个修改文件，均保留 |
| rainbond-console | v6.13.0-dev | a6fd54affc582faa8631d7bfc3a4f3e20a353b0c | clean |
| rainbond | v6.13.0-dev | 83fdaf80c3847d1d8f4f4af1af3cd3cdf201f9e9 | clean |

还核对了已安装 Rainskills 的相关公开代码、CLI/embedded 业务模块和已存在的部署会话记录。没有读取认证配置，也没有进行线上写入。Console 与 region 分别使用 console、region 两个逻辑数据库；报告中的保存与透传涉及两个独立的数据副本。

## 本次失败链路

```mermaid
flowchart TD
  A[交接任务指定 Redis 6379 stream] --> B[Console 工具 schema 允许 stream]
  B --> C[Rainskills 校验通过并原样传参]
  C --> D[Console 保存 stream 并传给 region]
  D --> E[region 嵌套端口校验未生效并保存 stream]
  E --> F[worker 调用 Transports stream 得到 nil]
  F --> G[Service 6379 端口没有生成]
```

部署会话“255 AI大模型：接入 Higress 与 Redis”的初始任务包含“Redis（6379 stream内部）”，实际调用 `rainbond_manage_component_ports(operation=add, port=6379, protocol=stream)`，返回记录也保存了 `stream`。

该会话的实际 `describe` 输出明确包含 `enum=[http,https,stream,grpc]`，因此旧枚举不仅存在于本地源码，也出现在当次目标环境提供的工具契约中。

[部署记录第 83 行](</Users/guox/Desktop/ai gateway/docs/plans/progress/255-ai-app-higress-redis-deployment.md:83>)记录了首次构建成功、启动因 Service 无端口失败，随后用户在普通 Console 端口页改为 `tcp`，同一组件恢复启动。[保存的回读证据](</Users/guox/Desktop/ai gateway/poc/rainskills-higress-assessment/255-deployment-live-evidence.json:98>)显示 6379 已为 `tcp`。这属于既有现场记录，本次没有重新探测线上状态。

## 一、Rainskills 如何处理协议

- [工具发现与 describe](/Users/guox/Desktop/Project/rainskills/bin/rainskills-tools.js:1060)读取 Console 的 `tools/list`，原样返回 schema。
- [枚举校验](/Users/guox/Desktop/Project/rainskills/bin/rainskills-tools.js:1090)拒绝不属于服务端 enum 的值。因此当前契约下 `stream` 通过，`tcp` 在确认和写请求之前即被拒绝。
- [调用转发](/Users/guox/Desktop/Project/rainskills/bin/rainskills-tools.js:1523)直接传递 arguments。batch 和 recipe 也复用同一校验，没有协议转换、删除字段或默认值注入。
- [批量幂等判断](/Users/guox/Desktop/Project/rainskills/bin/confirmed-batch.js:52)忽略未指定字段。现有 6379 为 `stream` 时，再请求 add 6379 而省略 protocol，可能被判为已满足并跳过。
- [工具缓存](/Users/guox/Desktop/Project/rainskills/bin/rainskills-tools.js:738)有效期为五分钟，按 endpoint、MCP 协议版本和时间判断，未绑定 Console 版本或 schema hash。该缓存会影响修复后的契约刷新，但无法解释长期存在于当前源码中的错误枚举。

[业务模块示例](/Users/guox/Desktop/Project/rainskills/rainbond-fullstack-bootstrap/modules/35-runtime-topology-rules.md:158)使用 `tcp`，与 Console 工具 schema 冲突。[embedded builder](/Users/guox/Desktop/Project/rainskills/scripts/build-skill-profile.mjs:331)复制业务模块，不转换端口协议。

源码、已安装 Skill 和 Agent 所带业务模块的这个文件内容一致。已安装包自报版本为 `0.1.50`；bridge 与 tag 源码存在帮助信息和构建等待超时方面的本地差异，协议处理没有相关差异。因此版本号不能证明整个安装目录逐字等于 tag，但这次也没有发现会改变协议行为的安装偏差。

## 二、Console 的工具契约与执行路径不一致

[MCPQueryService 的协议枚举](/Users/guox/Desktop/Project/rainbond-console/console/services/mcp_query_service.py:129)仍为 `http/https/stream/grpc`。顶层 protocol、批量 ports 项和旧兼容工具均继续暴露该字段。

| 执行入口 | tcp | stream | 缺少 protocol | 备注 |
| --- | --- | --- | --- | --- |
| Rainskills CLI，任意写入路径 | schema 拒绝 | 原样转发 | schema 放过，原样不传 | 此处还没有调用真实业务处理函数 |
| Console MCP 单端口 add 处理函数 | 接受 | 接受 | 400 | 仅要求非空字符串，未知字符串也能传到 service |
| Console MCP 批量 add | 400 | 接受 | 400 | 调用旧枚举校验 |
| Console MCP 单端口 update_protocol | 400 | 接受 | 400 | 调用旧枚举校验 |
| Console MCP 批量 update_protocol | 400 | 接受 | 400 | 调用旧枚举校验 |
| 普通 Console 端口编辑 | 可传入 | 未统一过滤 | 检查非空 | 这解释了为何用户手工修改 tcp 可以成功 |

单端口 add 处理函数接受 tcp，不代表 CLI 可以正常发送 tcp；CLI 会先按 schema 拒绝它。工具 schema、实际 handler 和普通 Console API 的行为是三套不同约束。

关键实现为 [handle_component_ports](/Users/guox/Desktop/Project/rainbond-console/console/services/mcp_query_service.py:2138)、[批量 add](/Users/guox/Desktop/Project/rainbond-console/console/services/mcp_query_service.py:2245)和 [normalize_port_protocol](/Users/guox/Desktop/Project/rainbond-console/console/services/mcp_query_service.py:5245)。CLI 的专用 JSON-RPC 路径和普通 MCP 最终都调用同一个服务，没有额外的 stream→tcp 转换。

[port_service](/Users/guox/Desktop/Project/rainbond-console/console/services/app_config/port_service.py:340)没有统一协议规范化。组件已 complete 时，协议原样发往 region 并保存 Console；尚未 complete 时，先保存在 Console，后续仍可能被带入 region。单端口和批量路径都能保存 stream。

正常 UI 协议查询读取的是 [protocol_child](/Users/guox/Desktop/Project/rainbond-console/console/views/protocols.py:46)，所以可以得到 tcp、udp、tcp+udp。该查询的异常 fallback 仍返回 http/stream，也是一个需要同步修正的残留。

[模板创建](/Users/guox/Desktop/Project/rainbond-console/console/services/market_app/new_components.py:390)及[源码检测](/Users/guox/Desktop/Project/rainbond-console/console/services/app_check_service.py:520)已有其他协议转换规则，MCP 没有复用它们。这使同一个中间件经不同入口创建时可能得到不同结果。

另有两套容易与当前工具混淆的接口：

| Console 入口 | 当前声明或处理规则 |
| --- | --- |
| 当前 JSON-RPC MCP，含 Rainskills API 路径 | http/https/stream/grpc |
| [OpenAPI serializer](/Users/guox/Desktop/Project/rainbond-console/openapi/serializer/app_serializer.py:34) | http/tcp/udp/tcp+udp/mysql/grpc；实际 ChoiceField 校验 |
| [OpenAPI 的 HTTP MCP serializer](/Users/guox/Desktop/Project/rainbond-console/openapi/mcp/serializers.py:88) | http/tcp/udp |
| 模板转换 | tcp/udp/tcp+udp/http，其他值回退 tcp |
| 源码检测的一条归一化路径 | tcp/udp/http，其他值回退 tcp |

源码检测的另一些路径和资源导入仍直接保存输入，并非所有非 MCP 入口都已经安全归一化。修复应落在公共写入边界，不能只修改一个工具的说明。

## 三、Go 核心发生了历史兼容回归

### stream 分组与 tcp 具体协议

[协议发现 API](/Users/guox/Desktop/Project/rainbond/api/handler/tenant.go:717)返回 `ProtocolGroup=stream`，其 `ProtocolChild` 为 tcp、udp、tcp+udp。组名不能直接当作当前组件的具体协议。

[Transports](/Users/guox/Desktop/Project/rainbond/util/portprotocol/transport.go:11)当前行为如下。

| 输入 | 转换结果 |
| --- | --- |
| 空值、http、https、grpc、mysql、tcp | TCP |
| udp | UDP |
| tcp+udp | TCP 和 UDP |
| sctp | SCTP |
| stream、未知字符串 | nil |

这张表描述运行时映射，不代表每个值都是所有入口对外承诺支持的协议。例如 sctp 未由上述协议发现 API 宣告。

### 回归提交

`2b3f1945b`，2026-09-10，`feat: support UDP and mixed-protocol gateway mappings`，引入 Transports 白名单并改写 Service 生成逻辑。

此前 inner Service 对 udp 使用 UDP，其余协议默认 TCP，因此历史 stream 可以生成端口。改写后遗漏 stream，导致：

- [inner Service](/Users/guox/Desktop/Project/rainbond/worker/appm/conversion/gateway.go:302)不追加对应端口。
- [headless Service](/Users/guox/Desktop/Project/rainbond/worker/appm/conversion/gateway.go:342)也不追加对应端口。
- [容器端口声明](/Users/guox/Desktop/Project/rainbond/worker/appm/conversion/version.go:1116)同时被省略。省略声明不一定阻止 Redis 进程监听，但无法补回 Service。

隔离复现覆盖原生 Service 治理与内置 mesh 两种 mode，均出现上述行为。并非只有原生治理受影响。

单 stream 端口会生成 ports=null 的 Service；若同一生成对象包含 stream6379 与 http8080，则保留 HTTP8080，Redis6379 静默消失。后者可能不会触发“Service 完全无端口”的错误，影响范围比本次启动失败更广。

### 为什么写入时没有挡住

控制器接收 [ServicePorts.Port 数组](/Users/guox/Desktop/Project/rainbond/api/model/model.go:1531)，元素的 [Protocol 字段](/Users/guox/Desktop/Project/rainbond/api/model/model.go:1542)虽然仍有旧校验标签 `in:http,https,stream,grpc`，但 [deepFields](/Users/guox/Desktop/Project/rainbond/util/govalidator/helper.go:71)只递归 struct，不递归 slice/pointer。数组中的校验未执行。

已实际复现：包装请求的 stream、tcp、udp、tcp+udp、未知值、空值全部通过；直接校验子对象时，stream 通过，tcp/udp/tcp+udp 反而被旧枚举拒绝。

[创建](/Users/guox/Desktop/Project/rainbond/api/handler/service.go:2000)和[更新](/Users/guox/Desktop/Project/rainbond/api/handler/service.go:2175)原样保存协议。恢复端口请求也使用嵌套数组，未知协议同样能通过校验。

因此不能只修递归校验而保留旧枚举，否则此前能够正常传入的 tcp/udp 会突然被拒绝。这里需要同步修正协议规范与写入边界。

## 四、0.1.50 与“移除字段”的历史核对

| 历史记录 | 已确认内容 |
| --- | --- |
| rainskills afdbedf，2026-05-15 | 已有 tcp 端口示例，非 0.1.50 新修复 |
| Console d13bb90e1，2026-07-01 | 引入当前旧的 http/https/stream/grpc 工具枚举 |
| Console 7651d61bb，2026-08-21 | 删除 env 工具 patch_scope/change_scope；端口 protocol 仍保留 |
| rainbond 2b3f1945b，2026-09-10 | 引入白名单并遗漏 stream 兼容 |
| Console 06887c5ff，2026-09-11 | 给模板/OpenAPI 补 tcp+udp 兼容与测试，没有修改 JSON-RPC MCP 或移除字段 |
| rainskills 20d4b72，2026-10-19 | 新增 recipe 测试，MySQL 仍以 stream 作为成功输入 |
| rainskills stable-v0.1.50=d670ec1，2026-10-29 | 更新版本、marketplace 和 generated gates，没有协议修复 |
| Console 8084cff47，2026-11-14 | 代码排版和兼容调整，协议字段与旧枚举仍在 |

核对了本地所有 refs 的相关字段历史，以及 rainskills 的 codex/rain67-skill-correction、multica-skills 分支，未找到端口 protocol 移除提交。前者曾增加“协议枚举与运行时不符时核对兼容映射”的说明，但没有实际修复映射。

create_component/create_component_from_image 的工具 schema 在抽查历史中本来就没有 protocol；本次写协议的是后续端口管理调用，不能用创建组件工具没有该字段来证明端口路径已修复。

## 五、验证结果及测试为何放过问题

本轮没有修改生产代码。所有新复现均在本地 mock、AST 提取方法或 Go overlay 中执行。

| 验证 | 结果 | 能证明的范围 |
| --- | --- | --- |
| Rainskills recipe/batch/source/embedded 相关现存测试 | 31/31 通过 | CLI 既有行为与静态契约 |
| CLI schema/describe/call 专项现存测试 | 3/3 通过 | schema 校验与传输 |
| 跨仓 Console 静态契约 | 2/2 通过 | 只覆盖 image/query/detail/failure-context，未覆盖 ports |
| CLI 15 种路径矩阵 | 与诊断一致 | call、batch、数组、recipe 均放行并透传 stream，拒绝 tcp |
| Console 26 个离线核对案例 | 与诊断一致 | 实际方法的参数、透传与执行顺序，无真实数据库 |
| Go 协议及 conversion 现存定向测试 | 通过 | 已有 HTTP/UDP/混合端口场景 |
| Go overlay 两个诊断测试 | 通过并记录缺陷 | 实际 Service 生成、混合端口丢失和嵌套校验行为 |

这些通过结果确认了当前行为，不能作为修复完成或真实 Redis 联通验收。

Console [现有测试](/Users/guox/Desktop/Project/rainbond-console/console/tests/mcp_query_service_test.py:2956)还明确断言 tcp 应当被拒绝，错误契约被测试固定下来。Rainskills [recipe fixture](/Users/guox/Desktop/Project/rainskills/tests/recipe-cli.test.js:6)没有真实协议 enum；[成功用例](/Users/guox/Desktop/Project/rainskills/tests/recipe-cli.test.js:38)使用 stream，但 mock 后端并未生成 Service。Go [Transports 测试](/Users/guox/Desktop/Project/rainbond/util/portprotocol/transport_test.go:10)缺少历史 stream 场景。这三个仓库的测试没有贯通同一个 Redis 端口。

Console [port_protocol_compatibility_test.py](/Users/guox/Desktop/Project/rainbond-console/console/tests/port_protocol_compatibility_test.py:18)已经测试 OpenAPI 与模板对 tcp/udp/tcp+udp 的兼容，但没有覆盖当前 JSON-RPC MCP。该文件本次只读核对，未运行。

复现日志和脚本位于临时目录，可直接检查：

- [CLI 31 项测试日志](/tmp/rainskills-redis-audit-node.log)、[3 项专项日志](/tmp/rainskills-redis-audit-bridge.log)、[跨仓静态检查日志](/tmp/rainskills-redis-audit-cross-contract.log)。
- [CLI 路径矩阵脚本](/tmp/rainskills-redis-audit-matrix.js)、[此前观察结果的整理摘要](/tmp/rainskills-redis-audit-matrix-summary.json)。
- [Console 实际方法隔离脚本](/tmp/rainskills-redis-diagnosis/console_protocol_repro.py)、[26 项核对结果](/tmp/rainskills-redis-diagnosis/console_protocol_repro.result.json)。
- [Go 临时诊断测试](/var/folders/sl/npbmkrm15sv3v0dj2lm3wl3h0000gn/T/rainbond-redis-protocol-audit-1l6ql7mw/diagnostic_test.go)、[overlay](/var/folders/sl/npbmkrm15sv3v0dj2lm3wl3h0000gn/T/rainbond-redis-protocol-audit-1l6ql7mw/overlay.json)、[实际输出](/var/folders/sl/npbmkrm15sv3v0dj2lm3wl3h0000gn/T/rainbond-redis-protocol-audit-1l6ql7mw/result.log)。

主要运行命令如下，分别在对应仓库执行。

```bash
node --test tests/recipe-cli.test.js tests/batch-cli.test.js tests/component-recipe.test.js tests/confirmed-batch.test.js tests/skill-console-contract.test.js
node --test --test-name-pattern='mutable calls validate Console tool schemas|schema validation covers Console enums|status, compact list, describe, and call' tests/api-bridge.test.js
python3 tests/console_tool_contract_test.py
python3 /tmp/rainskills-redis-diagnosis/console_protocol_repro.py --repo /Users/guox/Desktop/Project/rainbond-console
env GOTOOLCHAIN=auto /opt/homebrew/bin/go test ./util/portprotocol ./util/govalidator ./worker/appm/conversion -run 'TestTransports|TestAllows|TestMixedInternalAndHeadlessPorts|TestRestoreThreeIndependentMappingProtocols' -count=1
env GOTOOLCHAIN=auto /opt/homebrew/bin/go test -overlay /var/folders/sl/npbmkrm15sv3v0dj2lm3wl3h0000gn/T/rainbond-redis-protocol-audit-1l6ql7mw/overlay.json ./worker/appm/conversion -run '^TestRedis.*Diagnostic$' -count=1 -v
```

Console 当前 Python 环境缺少 Django，因此没有运行完整 Django 测试套件。AST 复现 mock 了外部服务，并移除事务装饰器，不能证明真实事务回滚。本轮未运行全仓 build/vet，也未以新建线上组件做端到端测试。

旁支检查还发现单端口新增失败时可能先写连接环境变量，以及批量更新后项参数错误时前项可能已调用 service。离线复现只能确认调用顺序；这两项不作为本次 Redis 启动失败的根因。

## 六、建议修复范围与顺序

1. **先修 rainbond 的历史兼容。** 明确将历史 stream 兼容为 TCP，覆盖 inner/headless/container port 和相关网关判断，使已存在的记录在升级后仍能工作。未知字符串仍应报明确配置错误，不能静默生成零个或部分端口。
2. **统一 region 写入边界。** create/update/restore 显式逐项校验与规范化协议，同步更新旧 struct 枚举。先做端口范围的逐项校验，比直接改全局 validator 的递归行为更容易控制影响范围。
3. **修 Console 契约和公共 service。** 暴露具体协议 tcp/udp/tcp+udp/http，并按平台兼容约定保留已有 https/grpc 等语义；历史 stream 在服务端转换。单端口、批量、普通 API、MCP、OpenAPI 应共用处理，修正异常 fallback 和拒绝 tcp 的旧测试。不能简单宣称所有运行时映射值都应对外公开。
4. **同步 Rainskills 及发布验证。** 用 Console 导出的真实 schema 测 call/batch/recipe，校验 CLI/embedded 示例与枚举一致；补 Redis6379 从请求到 Service 的跨仓契约。服务端更新后刷新旧工具缓存，并记录 source revision/hash。
5. **单独处理存量配置。** 通过受控的平台接口检查并修正 Console、region 中已保存的 stream；不能只改 Console 的一个数据副本。修复结果应核对 Service 确实有 TCP6379，并验证真实依赖方向上的 Redis 连接。

若目标是减少模型手填字段，需要先定义服务端默认值、已存在端口保留规则及显式协议覆盖能力。仅从 schema 移除 protocol 会使新建/更新缺参；仅移除 enum 会放开更多字符串；两种做法都无法替代历史兼容和 worker 防御。

完整修复应至少覆盖 stream 兼容、tcp 正常、UDP/混合协议不退化、未知值写入前拒绝、混合 Service 不丢端口、已有 stream 数据恢复，以及真实 Redis TCP 联通。当前诊断已完成，以上代码修复尚未实施。

## 七、长期方案评估：移除具体协议 stream，收敛历史兼容

补充评估澄清前文“先恢复兼容”的含义：它属于升级保护，不应成为继续对外公布 stream、继续保存 stream 的长期方案。

| 方案 | 判断 |
| --- | --- |
| 所有入口、运行时和历史制品立即拒绝 stream | 新契约较干净，但尚未盘点存量数据、旧客户端及快照，无法证明升级安全；还可能误删仍有效的 ProtocolGroup |
| 只在 Transports 中永久增加 stream→TCP | 能修复当前运行失败，但 MCP 仍引导错误值、数据继续分叉、校验缺陷未修，不能作为完整方案 |
| 新写入统一具体协议、迁移存量、历史入口集中转换 | 推荐；对外和持久化使用规范值，升级兼容有清晰范围和退出条件 |

进一步核对发现，[region 数据模型](/Users/guox/Desktop/Project/rainbond/db/model/tenant.go:431)已经定义 http/https/tcp/grpc/udp/mysql/tcp+udp，与 API 请求模型和 MCP 的旧 enum 不同。它可作为梳理共同定义的起点，但不代表模型标签已形成数据库约束，也不代表所有能力都已由发现 API 宣告。

推荐最终状态如下：

1. **具体协议的新建和编辑选项移除 stream。** Redis 为 tcp；保留 protocol 字段以表达 HTTP、TCP、UDP、混合协议等差异。规范值定义由 region 维护，Console、MCP、OpenAPI 和测试对账，避免继续各写一套 enum。
2. **新保存的数据只允许规范值。** 过渡期间若需要接收旧客户端请求，先把确定的历史别名 stream 转为 tcp，再保存和响应；拒绝未知字符串，不能把所有未知值都默认为 TCP。
3. **在线存量先读取兼容，再迁移。** 过渡期间旧数据加载时规范化为 tcp，避免部署、升级、回滚时失败；对 Console/region 两个数据库的存量作幂等核对与迁移，验证生成的 Service 及实际连接。
4. **旧模板和快照在导入/恢复边界转换。** 不要求重写不可变历史制品；把兼容集中到历史输入处理，避免恢复时把 stream 再次写回数据库。其他协议如 http、grpc、mysql 不能仅因底层同为 TCP 就全部折叠成 tcp。
5. **新写接口的过渡兼容有退出条件。** 当前调用方已升级、可写在线数据无 stream、导入恢复已规范化、回归测试通过后，正常写接口可拒绝 stream。历史制品导入兼容可继续保留；不能仅凭一段时间没有报错就删除。
6. **worker 仅消费规范值并明确报错。** 完成读取边界治理后，Transports 保持具体协议映射；不能对未知值继续返回 nil 后静默丢端口。

ProtocolGroup=stream 仍表示协议分组，保留该分组与移除 protocol=stream 并不冲突。此方案是对总体修复目标的补充分析，尚未实施代码修改或数据迁移。
