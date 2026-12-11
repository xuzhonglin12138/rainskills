<!-- generated-by: scripts/sync-runtime-contracts.mjs -->
<!-- source-sha256: 62178174983e5599f0f0c3048615c5935fbd79a33a68aa78f89ab09a23b7fbca -->
<!-- profile: cli -->
# CLI 宿主适配（按当前宿主读取）

固定 `<target>`：Codex=`codex`、Claude Code=`claude`、Pi Agent=`pi`、DeepSeek Harness=`dsh`、WorkBuddy=`workbuddy`、Hermes Agent=`hermes`。全部使用同一受保护运行环境与命令契约，不另配客户端 MCP。

## 所有宿主

连接/重新授权必须使用浏览器 Device Flow，不复用 Shell 中缓存的 JWT，不要求用户在聊天粘贴凭据。Device Flow 不依赖 stdin TTY；旧平台 loopback 手动粘贴才需要交互终端。保持原命令附着，浏览器成功页面不等于连接完成。仅退出码为 0 且 `rainskills.runtime-connect-result.v1` 返回 `state=connected` 才继续业务。运行中不得另起 runtime status、重复连接或读取后续专项资料。RAINSKILLS_AGENT_WAIT_REQUIRED:runtime-connect 与 RAINSKILLS_AGENT_WAIT_COMPLETE:runtime-connect 都不替代最终退出码。

CLI 业务 JSON 使用 stdin；带 `--input -` 的短命令前台执行，单引号 heredoc 传完整 JSON；不得 echo/argv 传 JSON，不合并 stderr，不后台化短命令。watch 使用同一持久句柄，取消或到总预算后停止；只报告状态变化与真实 blocker。

## Codex

命令返回 `session_id` 后，对同一个 session_id 使用 `write_stdin` 空输入轮询直至 `exit_code`。根据当前宿主权限流程申请受保护目录访问，不修改目录权限、不复制凭据、不因权限错误建议重装。

## Claude Code / Pi Agent

保持命令附着；工具返回持续任务句柄时，使用该宿主的等待接口跟踪原句柄直到退出。没有持续句柄能力时报告暂停及原 event/receipt，不重新创建平台任务。

## DeepSeek Harness / WorkBuddy

连接和 watch 保持原命令附着；宿主转换为持久终端或后台任务时，仅轮询原句柄。WorkBuddy 安装/更新/修复不得主动后台运行、使用 & 或 nohup；授权错误与 SAFE_DELETE_BULK_CONFIRM_REQUIRED 通过宿主处理，不拆分删除或重复启动来规避。安装后技能清单未刷新则刷新或新建任务，不退回 Sites。

## Hermes Agent

授权与长观察用 `terminal` 且 `background=true`；取得 session_id 后使用 `process(action="poll")` 获取当前输出，使用 `process(action="wait")` 等待退出。wait 超时继续等待同一 session_id；不得另起 runtime status 推测。短业务命令保持前台并用 stdin。已打开会话安装 Skill 后执行 /reset 或新建会话刷新目录。
