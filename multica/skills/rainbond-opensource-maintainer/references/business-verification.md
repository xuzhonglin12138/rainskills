# 验证能力发现与业务验收

先读 Agent 的 runtime-tools.json，并核对执行用户、包元数据与实际路径。固定帮助命令和参数错误不是能力缺失，不要仅搜索宿主工具列表或调用安装器帮助作结论。

## 受限入口探针

正确入口是 `node <home>/.rainbond/bin/rainskills-tools.js delivery probe --input - --skill-id rainbond-delivery-verifier`，JSON 经 stdin 传入，必需 policy_version、url、method。示例输入为 `{"policy_version":"rainskills.delivery-probe-policy.v1","url":"https://example.com/","method":"HEAD"}`，使用时必须替换成来自当前平台事实的真实候选地址。

它是本地 adapter，不要求出现在 Console tools/list 中。`rainskills.js --help` 是安装/运行环境管理入口，不用于发现该能力。旧版 `delivery probe --help` 会返回 E_INPUT_INVALID；这只说明调用形式不被接受，不说明 probe 不存在。新帮助可显示固定契约；仍需实际执行正确探针才能判断访问结果。不要把 rejected/网络失败与缺少实现混为一谈。

探针不携带实例凭据、Cookie 或授权头；限制仍按 delivery-verifier 的真实策略。普通浏览器、curl 不替代该入口证明。实际模块缺失时按 rainskills 维护技能修复已授权安装、核对运行包实现哈希及注入副本，保留来源 commit，不能只比较外层 shim 与源文件。

## 独立核心业务验证

探针与核心业务是两条证据链。禁止浏览器代替探针，不等于禁止浏览器完成已授权的管理员初始化、登录、文章/附件、工作区/文档问答等业务。已有候选地址、正确范围和独立可做的业务步骤时，不应因为探针调用写错而宣布所有 UI 操作不可执行。

当前已知正常 multica 用户有专用 Playwright 工具目录，见 runtime-tools.json。读取包元数据，复用固定版本和 Chrome，显式 `chromiumSandbox:true`；先用本地 data/about:blank 做轻量启动、DOM与截图检查，再验证实际应用。没有原生 browser connector 不代表 Node 脚本不可用。依赖真正缺失时可按任务范围使用官方 npm 来源安装固定版本到专用工具目录，保留锁文件和来源；不关闭沙箱、不挪用无关浏览器会话。

业务用例按应用核心价值制定，不限于首页200。正常部署上完成真实读写/模型输出和持久化回读；先检查是否已有用户配置，不能重置初始化、覆盖账号、清库或破坏数据来完成测试。必要测试数据与正式配置分别管理，结束时记录测试对象，不擅自删除用户数据。

## 阻塞前的最低证据

记录正确调用、错误代码/类别、实际包/路径/来源、已尝试的官方支持修复与仍可独立完成的步骤。缺证据时继续调查，不泛化为“缺浏览器/CLI不提供/请用户修复”。成功后给出可重复的业务结果和证据，不把假定或一次初始化页面当验证成功。


先规划一条真实核心业务和必要持久化用例，复用当前身份与沙箱已验证的模块和smoke入口。按 [execution-efficiency.md](execution-efficiency.md) 处理无新事实的重复调查；不得为省步骤关闭沙箱、清库或以200代替业务结果。
