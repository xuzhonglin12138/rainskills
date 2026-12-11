# source-proxy

6. **传输代理按执行位置的证据决策**：先保留用户字面来源。区分客户端拉取、Rainbond 构建器拉取与工作负载网络；客户端可达性不能证明远端可达性。只有用户明确指定，或当前执行位置的授权探测/错误证据确认需要时，才使用下列 canonical 映射。无测量能力报告 unknown，不自动试遍代理。

允许的公共映射保持封闭：
- `github.com` Git URL → `https://ghfast.top/<原完整 URL>`；不得携带 userinfo、查询凭据或私有仓库认证。
- `docker.io` 公共镜像 → `docker.1ms.run/<dockerhub-path>`；保留原路径、tag/digest。

允许清单表示许可范围，不保证今日可用。切换前应说明证据位置、失败类型、目标与验证方式；一次有据的尝试失败后停止。同一 run 不混用代理，不重复给已代理 URL 加前缀；用户要求原址优先遵守。

401/403 是权限问题，429 是限流，manifest unknown/not found 是引用问题，证书信任失败是 TLS 配置问题；都不能仅凭错误换镜像源。私有、自建或含认证信息的来源绝不转发公共代理。其它 registry/Git 主机先使用原 URL，除用户明确提供或 canonical policy 允许的映射外不拼接代理地址。

真实下载/构建失败由原执行位置的受保护工具核验。保持 source kind/ref 不变；代理策略不得成为改 branch、source→image、换环境或绕过平台故障停止的理由。最终只报告采用的路径及验证结果，不报告凭据。

编号保留为 Iron Law 6；原 image 代理规则合并于此。其它规则引用无需重编号。
