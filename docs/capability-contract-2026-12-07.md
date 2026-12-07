# 能力菜单适配证据（开发记录，未发布）

## 目标与边界

用户批准修复目录、全量搜索、错误反馈、草稿保护，并要求参考 Codex 实际交互及 GitHub 同类项目。本轮不安装到用户 desktop profile、不推送或发布。当前正式版本仍为 v0.2.2。

## 当前宿主：DSH 0.2.2-rc.5

依据已安装源码（ASAR 内文件可由 read 工具读取）：

- `@deepseek-ai/dsh/src/profile-boot.ts:326-341` 提供 `profileContext`，`dir: composed.profile.dir`；必须通过 `inject` 声明访问。
- `@deepseek-ai/dsh-shell-env/src/index.ts:159-181` 为每次 shell 构造 DSH_PROFILE_DIR 等 overlay，不保证 Host process.env 有同名值。插件不应使用 shell 有值作为生产证明。
- `@deepseek-ai/dsh-client-ui-skill/src/client/index.ts:192-204,224-232` 原生技能源返回 `{ text: `/${candidate.name} ` }`；lexicon 负责视觉装饰。
- `@deepseek-ai/dsh-client-ui-conversation/src/client/input/editor/text-ref.ts:1-15,52-69` 的技能装饰保留普通文本语义，不是原子引用对象。
- `@deepseek-ai/dsh-tool-skill/src/index.ts:429-450` 使用 `/(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/g` 扫描直接用户消息的所有文本块、去重；181-207 查找并注入技能正文。因此原生 `/name ` 文本有实际 Host 加载语义，不需伪造 chip。
- 不得伪造 `source: 'skill'` 的 ReferenceInsert；原生技能源无 codec，序列化会报 `slash: no serializer for reference source "skill"` 并阻止发送。

## 实施取舍

1. 插件目录只使用当前 ctx.profileContext.dir，不扫描其他 profile，不按源码位置猜，不用 ambient env fallback。
2. 技能最小适配复用原生 `/name ` 的 Host gesture，但不可让消息以该 token 开头：宿主原生技能源明确说明，同名 host command 会先于 prompt 认领整行。插入使用普通正文前缀（中文 `使用 /name `、英文 `Use /name `），在保留 Host 技能加载语义的同时避免 model/status 等命令碰撞。验证合法名称和空白边界，保护捕获的光标及 draftRev。实际页面视觉装饰及发送加载仍需验收，不以代码检查代替。
3. 插件列表暂为管理入口。已安装不等于启用，更不等于当前会话可调用；不创建无绑定的能力标签。
4. 查询目录与空态预览分离：预览可限制数量，搜索不能限制在前四条。

## GitHub 同类实现

### Reference Anything

仓库 https://github.com/Chael-Chael/dsh-reference-anything ，核实提交 `8e37dcde13aa31909fbd1239c468cfdbb3844f2b`。

- `src/client/source.ts:835-892` 复用远端 commands/skills 目录，技能选中返回 `/name `；不直接执行或自动提交。
- `src/client/index.ts:41-51,470-475` 分别注入 remote.commands/remote.skills 并注册源。
- 借鉴薄候选适配和原生文本结果，不复制 `menu-opening.ts` 对 sessionOf/menu.set 的包裹、官方 JSON 解析或完整外部引用体系，降低插件叠加风险。
- 固定提交 LICENSE 已核实 MIT，版权 Chael-Chael 与 tuxyw123；本轮不复制源码或资产。若后续复制须保留许可并另核对 NOTICE 与第三方内容。

### Codex UI

仓库 https://github.com/MichengAI/dsh-codex-ui ，核实提交 `cf7c6f92d8e6e76a19050975d8dac364bf736a0f`。

- `src/client/composer/input-history-keyboard.ts:12-74` 的事件让行、IME 和边界检查、唯一编辑器定位、disposer 可作为机制参考。
- 不直接照搬它的 slot/API 名称，须以当前宿主契约为准；避免与其历史快捷键同时启用。
- GitHub 元数据标注 Apache-2.0，尚未逐份审阅第三方许可。本轮未复制代码。

## 验收要求

自动测试、真实页面菜单操作、Host 技能加载证据分别记录。正确回答或可见标签单独均不足以证明实际加载。测试前后保留用户已发消息、草稿、附件及其他插件状态；不自动发送收费模型请求。

截至代码冻结：lead 与独立审查均重跑 `npm test` 103/103，`node --check client.js`、`node --check index.js` 与 `git diff --check` 均通过。预审复现的插件操作 ID 碰撞、malformed drill 静默空列表、技能命令名碰撞均已补测试关闭。菜单测试使用手工 hooks harness，不能替代真实 React/Lexical 或卸载生命周期验收。

真实页面测试已确认独立 profileContext.dir/home，并完成 11/11 检查：真实 94 项技能目录、第六项名称/说明与插件 ID 搜索、中间光标插入两侧草稿保留、原生 + / 菜单；模拟同名 status/model 技能、32 项长列表和 503 故障后撤销模拟并真实重试恢复。pageerror=[]。技能为可编辑原生文本装饰，非 atomic chip；未发送模型请求，Host 加载语义仅经源码核实。QA 服务器已停止，原用户 GUI 保留。用户已授权测试通过后同步 GitHub，安装本机版本仍需另行授权。
