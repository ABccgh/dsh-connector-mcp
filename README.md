# dsh-connector-mcp

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的本地 stdio MCP 服务：把 CK3 官方 Wiki、PRTS（明日方舟 Wiki）和本机 Steam 的只读工具集，提供给 **插件 → 连接器 → 自定义 MCP 服务器**。

本包是独立的 MCP Server 源码，不是 `plugin_manager` 安装的 DSH bundle。GitHub 托管 MCP 由 DSH 自己的受管远程服务器行配置，不由本包提供。

## 包含的服务

| serverName | 启动参数 | 工具 | 上游实现（vendored `lib/` 的来源） |
|---|---|---|---|
| `ck3wiki` | `server.mjs ck3wiki` | 12 个，`mcp__ck3wiki__ck3wiki_*` | [ABccgh/dsh-ck3-wiki](https://github.com/ABccgh/dsh-ck3-wiki) `0.3.0` @ `12f4f51ba82c77aad1ee0f5c6b3cba0b3933fdd1` |
| `prts` | `server.mjs prts` | 10 个，`mcp__prts__prts_*` | [ABccgh/dsh-prts](https://github.com/ABccgh/dsh-prts) `1.1.0` @ `b8d3eff4c13c98d90b586dfcf5cfeb98619ed5f4` |
| `steam` | `server.mjs steam` | 14 个，`mcp__steam__steam_*` | [ABccgh/dsh-steam](https://github.com/ABccgh/dsh-steam) `0.3.0` @ `f67850c8009567c989edd035ad6d1b992c57e99e` |

上游本身仍是可用的原生 DSH 工具插件；本仓库是固定这些实现的只读 MCP 外壳。三个上游均为 MIT，许可随各自的 vendored 副本保留。

## 工作原理

- `server.mjs` 启动 JSON-RPC stdio 服务。stdout 只写 MCP 协议，日志写 stderr；错误文本和日志中的注入密钥会被替换为 `[redacted]`。
- `adapters/index.mjs` 通过 `adapters/context.mjs` 的最小伪 Cordis 上下文加载 `vendor/<服务>/lib/index.js` 的原始 `apply()`，捕获它注册的 ToolDefinition。HTTP、MediaWiki 解析、wikitext、缓存、限速、Steam 库读取和输出文本均复用原实现。
- `tools/list` 的工具名称、描述、输入 JSON Schema 与上游注册定义一致；`tools/call` 接受取消信号，把原文本结果映射为 MCP 文本内容，工具异常映射为 `isError: true`。MCP 不保留原生插件的界面展示钩子。
- `servers/*.json` 是运行配置。Wiki 两项保留原 UA、超时、缓存、限速、证书等设置，`webFallback` 为 `false`：独立进程没有 DSH `web` 服务兜底，只使用直达 HTTP；状态工具也如实报告 `webFallback=off`。
- `node_modules` 不在版本库中。`package.json` 固定官方 MCP Server SDK `@modelcontextprotocol/server` / `@modelcontextprotocol/core` `2.2.0` 与 `zod` `4.6.6`（MIT）；运行时不需要读取 DSH 的 `app.asar`。

## 环境要求

- Node.js ≥ 22（在 DSH `0.3.0-rc.2` 自带/绑定的 Node 上验证；Windows 可用 DSH 的 Electron 以 `ELECTRON_RUN_AS_NODE=1` 作为 Node）。
- DSH 需要启用「连接器」和 MCP 管理器：Web/Desktop 的 `dsh-web-app` 已带 MCP 管理器，profile 启用 `@deepseek-ai/dsh-client-ui-connectors` 后插件页出现「连接器」标签。

## 安装

```powershell
git clone https://github.com/ABccgh/dsh-connector-mcp.git
cd dsh-connector-mcp
npm install --omit=dev
```

依赖只有上表的固定版本；不需要构建步骤。

## 在 DSH 中使用

打开 **插件 → 连接器 → 添加 MCP 服务器**，选择「本地命令」，分别添加三个服务器。也可以用 profile 补丁中的受管行，例如：

```yaml
- insert:
    - id: mcp-server-ck3wiki
      name: '@deepseek-ai/dsh-mcp-manager/server'
      config:
        serverName: ck3wiki
        transport: stdio
        command: '/absolute/path/to/DeepSeek Harness'   # 或装有 Node ≥22 的 node 可执行文件
        args:
          - '/absolute/path/to/dsh-connector-mcp/server.mjs'
          - ck3wiki
        cwd: '/absolute/path/to/dsh-connector-mcp'
        env:
          ELECTRON_RUN_AS_NODE: '1'                      # 仅用 DSH 的 Electron 作为 Node 时需要
        toolCallTimeoutMs: 60000
```

用同样的形式增加 `id: mcp-server-prts`、`serverName: prts` 的参数 `prts`，以及 `id: mcp-server-steam`、`serverName: steam` 的参数 `steam`。

Steam 的 Web API Key 不写进配置。DSH 的受管 MCP 行会把凭据模板解析后注入子进程：

```yaml
        env:
          STEAM_API_KEY: '${credential:STEAM_API_KEY}'
```

Key 可放在 DSH 凭据存储的 `STEAM_API_KEY` 引用、DSH 启动环境或原有 `.dsh/.env`。独立调用本服务时也可由调用方设置同名环境变量。`steam_status` 会报告 Key 是否配置及长度，不显示值；经 DSH 注入时来源显示为 `env（只读）`。

三点注意：

1. **自定义连接器行使用默认图标和 serverName**，不是带品牌图标的官方连接器卡片；官方名单由 DSH 内置。
2. 工具名带 MCP 命名空间前缀。原先依赖 `ck3wiki_*`、`prts_*`、`steam_*` 的提示、技能或预设需改为 `mcp__<serverName>__…`。
3. 本地命令在 Host 上以用户权限运行，不经过沙箱。工具是只读语义，但这不等于操作系统隔离；只启用你信任的本地源代码。

## 测试

```powershell
npm test
```

`tests/bridge.test.mjs` 使用独立实现的最小 stdio JSON-RPC 客户端，覆盖：三种服务的工具数量（12/10/14）与名称、MCP 发现结果逐项等于原定义、错误返回、未知工具、stdin EOF 正常退出，以及 Steam 哨兵密钥不会出现在工具输出、stdout 或 stderr。

## 更新 vendored 实现

1. 从对应上游仓库取出目标提交的 `lib/`，替换 `vendor/<服务>/lib/`，保留其 `LICENSE`，并更新本 README 与 `vendor/mcp-sdk-manifest.json` 记录的版本/提交。
2. 运行 `npm test`；若上游改了工具名或 Schema，同步更新测试期望和 README。
3. 在 DSH 连接器页关闭并重开对应行，让管理 MCP 实例的 Host 重新启动子进程。仅改 `servers/*.json` 也需要重载该行。

## 安全

- 仓库和配置模板不保存真实令牌。不要把 GitHub PAT、Steam Key、`.credentials.yaml`、`.env` 或本机 profile 提交进来。
- 本服务不代理 GitHub 写操作，不发送 Steam/GitHub 写请求；Steam 的公开查询或需要 Key 的只读查询取决于上游实现和调用时传入的参数。
- 发布前可运行 `git grep -nE 'ghp_|github_pat_|STEAM_API_KEY=' -- ':!README.md' ':!tests/*'` 做基本检查；它不能替代对真实运行配置的扫描。

## 许可

MIT。上游 vendored 代码与官方 MCP SDK 的许可文本均保留在对应目录；各组件版权归原作者所有。

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
