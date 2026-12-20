# Archery Pro · Archery 增强版

在 DBX 里写 SQL、核对查询结果、处理 Archery 审核工单。支持按工单保存查询标签，把结果选区直接粘贴到 Excel，或按业务键对比两次查询。

[安装与连接](#安装与连接) · [查询工具箱](#查询工具箱) · [构建与发布](#构建与发布) · [English](#english) · [更新记录](CHANGELOG.md)

![演示数据：选中四行四列，可选是否带列名](docs/query.png)

## 安装与连接

需要 DBX 0.6.43 或以上版本、可访问的 Archery 服务和有相应权限的账号。

1. **本地试用**：在 DBX 插件中心选择与系统、芯片匹配的 `.dbxp` 文件。开发包未签名，请只在确认来源后临时开启「允许未签名开发包」，装好后关闭此选项。
2. 新建 **Archery Pro** 连接。插件 ID 为 `io.github.imyanshi.archery-pro`，原版的连接和本地工作区不会自动转入。
3. 例如登录地址为 `https://archery.example.com:8443/archery/`：协议选 HTTPS，域名填 `archery.example.com`，端口填 `8443`，上下文路径填 `/archery`。站点位于根路径时留空。输入账号和密码，优先使用会话登录，按需完成二次验证。
4. 在「SQL 查询 → 在线查询」选择实例和库。点击「实例资源」展开资源树。元数据和可执行的查询取决于当前账号的权限。

## 从查表到核对结果

- **查表**：按 ⌘/Ctrl + K 搜索实例、库、表和历史 SQL。需要找字段时，在当前库主动启动逐表搜索，可中途停止。右键表名生成选列查询或 COUNT。
- **写 SQL**：输入 `sf` 再按 Tab 展开 SELECT 片段。支持表别名、字段注释和同名 JOIN 键提示。提示不代表真实外键关系。查找替换、多选和自定义片段在「查询工具」中。
- **执行**：⌘/Ctrl + Enter 运行选区或光标所在语句。多条语句依次执行，遇错停止，整批保持开始时的目标和行数限制。切换目标后，旧结果保留来源标识。
- **整理结果**：点击列名排序，拖选单元格后复制或导出 Excel。粘贴长整数或前导零编号前，打开「复制 → Excel 文本模式」。脱敏复制仅处理常见手机号、身份证号及邮箱，分享前请复核。
- **跨环境对比**：在「更多」中选择结果对比，可加载另一环境的结果快照。用两侧都唯一的业务键对齐，检查行数上限。比较基于已经返回的全部行。
- **继续排查**：右键固定标签，双击改名，⌘/Ctrl + Shift + T 恢复最近关闭的 SQL。用「查询工具 → 查询工作区」保存一组标签和目标，不保存结果。
- **修复预览**：仅支持未脱敏的 MySQL 系单表直接字段结果。选择定位列、修改列和新值，可生成核验、修改及回滚 SQL。预览不执行 SQL，需自行核对目标、唯一性和受影响行数。

![按字段生成 SQL](docs/generate.png)

## 查询工具箱

打开「查询工具 → 查询工具箱 → 配置 → 导入本地模板」，选择 [示例 JSON](docs/templates.example.json)。示例只回显参数。核对草稿后保存，再输入编码，预览后在新标签中手动执行。

- 文件上限 128 KiB，两个字段均为字符串，不使用的项填空字符串。`tenant` 使用 `{{tenant_num}}`；`chain` 使用 `{{request_num}}`，可附加 `{{tenant_num}}`。占位符外不要加引号。
- 日志模板单独设置。例如 `https://logs.example.com/search?q={traceId}`。右键单元格，确认目标后才会把 TraceId 交给默认浏览器。不要在地址中写入令牌。
- 业务模板请放在仓库外。插件按 Archery 环境在本机保存配置。同一服务地址的连接可能共享查询标签和模板。

![仅使用示例参数的模板导入界面](docs/templates.png)

## 数据与权限

插件使用 `host.workbench`。Go 后端负责登录、请求 Archery、保存本地状态和文件。插件数据目录中的 `session.json` 含会话 Cookie，`ui-state.json` 可含 SQL、查询目标及模板。结果快照为明文，包含全部返回数据。不要将这些文件随问题报告上传。审核、提交、执行或回滚工单可能改变真实业务状态，应按组织授权操作。

## 构建与发布

使用 Node.js 20+、pnpm 10.11.0、Go 1.22+ 和 DBX Plugin CLI 0.1.9。在仓库根目录运行：

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
(cd backend && go vet ./... && go test ./...)
npx --yes @dbx-app/plugin-cli@0.1.9 package .
```

生成的开发包在 `dist/`。发布与插件版本一致的 GitHub Release（例如 `v1.0.0`）会触发 [多平台构建](.github/workflows/plugin-release.yml)。GitHub Release 提供候选包，官方插件中心另需 [DBX Store 审核和签名](https://github.com/t8y2/dbx-store/blob/main/CONTRIBUTING.md)。

## English

Archery Pro is an independent DBX workbench for Archery. It supports SQL completion, review workflows, saved tabs, Excel range export, comparison by business key and local query templates. Install a trusted package for your platform in DBX 0.6.43+ and create a new **Archery Pro** connection. Provide the Archery hostname, port and optional base path separately.

Open **Query tools → Query toolbox → Settings** to import the [sample templates](docs/templates.example.json). Check SQL before running it. Keep session data, business queries and unmasked snapshots private. Repair previews generate text only; workflow actions can affect a real database.

## 来源与许可

基于 [nixing178/dbx-plugin-archery v0.1.0](https://github.com/nixing178/dbx-plugin-archery/tree/v0.1.0) 独立修改，由 imyanshi 维护。原作者版权及修改说明见 [NOTICE](NOTICE)。项目遵循 [Apache-2.0](LICENSE)，随附的 [DBX Go SDK](backend/third_party/dbx-plugin-sdk/LICENSE) 保留其许可。
