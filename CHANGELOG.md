# 更新记录 / Changelog

## [0.2.3](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.2.3) — 2026-12-07

- 主菜单搜索从前四条预览扩展为完整插件/技能目录，覆盖名称、ID 与说明文字；无查询时仍保留精简预览。
- 插件目录改用宿主注入的 `profileContext.dir`，移除按源码路径、环境变量和其他 profile 猜测的逻辑；校验包名、去重，并在当前 profile 不可用时返回不泄露本机路径的错误。
- 菜单区分加载中、空目录与读取失败，提供重试；格式错误的响应不再静默变成空列表，关闭菜单或切换会话后忽略过期结果。
- 技能插入保留捕获的光标/选区与草稿修订号，拒绝变更后的旧位置。使用带普通正文前缀的原生 `/技能名 ` 手势（如 `使用 /ffmpeg-skill ` / `Use /ffmpeg-skill `），避免同名宿主命令碰撞；它是普通文本，不是 atomic chip，不自动发送消息。
- 插件条目明确为管理入口，不是当前消息的能力选择或工具调用；修复插件 ID 与菜单动作同名时误走动作分支的问题，管理页失败保留可见错误。
- 键盘选择跳过禁用项、过滤后校正选中项并滚动到可见位置；不接管原生菜单或输入法组字。
- 仅将 package 与 lock 根版本同步到 0.2.3，不更换依赖。安装说明和仓库市场元数据统一为 v0.2.3 目标。
- 验证：103 项自动测试、语法检查与独立代码审查通过；真实 UI QA 11/11 通过，覆盖 94 技能全量搜索、光标/选区、键盘、原生菜单、ID 碰撞及错误恢复；lead 已复核主菜单/中间光标截图无溢出。错误恢复包含模拟 503，状态/模型验证限于 UI 与接口边界。本轮无模型请求，未实证消息提交后的 Host 技能正文加载。
- Fixes: full-catalog search, authoritative profile identity, visible loading/error/retry states, stale-draft protection, native skill text gestures with a prose prefix, plugin/action ID isolation, and keyboard navigation fixes. 103 automated tests, independent review and 11 real-UI QA cases passed. Error recovery includes a mock 503; status/model checks cover UI/API boundaries only. No model request or post-submission Host skill-loading proof was produced.

## [0.2.2](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.2.2) — 2026-12-07

- 添加菜单把「已安装插件」和「技能」提到能力分组之前，主菜单打开即可看到真实插件和技能，而不是只看到一排禁用项。
- 已安装插件显示友好名称（去掉 scope 和 `dsh-` 前缀并分词），例如 `@copylee/dsh-office` 显示为 “Office”、`@dightendless/dsh-bridge-browser` 显示为 “Bridge Browser”；插件行使用首字母图标，名称与说明分行省略。
- 主菜单保留「查看全部插件 / 查看全部技能」入口；子菜单仍显示完整列表。插件名与技能名分开限宽，技能说明用剩余空间省略。
- 技能点选后插入“使用 <技能名> 技能：”，不发送消息、不改变草稿以外的状态。
- 验证：76 项自动测试通过；隔离 DSH Web 实例与桌面 DSH 0.2.2-rc.5 均实测主菜单内联插件/技能、子菜单、技能插入；桌面宿主路由需重新加载插件后生效。
- Inline installed-plugin and skill previews now appear before the capability group, with friendly plugin names, first-letter badges, and drill-down entries for the full lists.

## [0.2.1](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.2.1) — 2026-12-07

- 添加菜单新增「已安装插件」和「技能」两个真实子列表，数据分别来自当前 profile 的 bundle 清单和当前会话的技能目录，不再把「技能」显示为禁用项。
- 插件列表显示已安装插件的中文名或包名、一句话说明；技能列表显示技能名和说明，点选后把“使用 <技能名> 技能：”插入输入框。
- 修复之前添加菜单只显示一排禁用项的问题；菜单宽度 296px，技能名与说明分行省略，避免描述把名称挤没。
- 宿主端新增两个只读路由：/dsh-input-recall/skills?sessionId= 和 /dsh-input-recall/plugins，只允许本机同源请求，不返回技能正文或文件路径。
- 验证：74 项自动测试通过；隔离 DSH Web 实例实测插件列表、技能列表和技能插入。桌面版需要重启 DSH 让宿主路由生效。
- The Add menu now lists installed plugins and current-session skills from real host data. The skill row inserts a “Use <name> skill:” prompt. Two loopback-only read routes serve the lists; no skill bodies or paths are exposed.

## [0.2.0](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.2.0) — 2026-12-06

- 输入工具行新增独立的「＋ 添加」入口；宿主提供命令注册接口时，也会注册「添加上下文」。两个入口仅作用于当前会话，不替换宿主原生 `+` 与 `/` 菜单。
- 回形针和添加菜单里的「引用文件或会话」复用宿主引用选择器，不预写 `@`。鼠标打开添加菜单时记录光标和草稿修订号；修订号变化后不会使用旧位置。
- 添加菜单的「模型」与「推理」连接 DSH 真实模型目录与当前会话状态，沿用宿主实际返回的分组、路线推理等级和错误；不伪造模型、推理等级或上下文百分比。
- 添加菜单的「状态」展示当前会话、工作区、模型与权限；上下文缺失时显示 `—`。
- 添加菜单的「插件」「定时任务」仅在宿主确实注册对应主面板时启用；「新会话」「派生会话」「归档会话」仅在宿主提供真实能力且为普通会话时启用，归档须先确认；运行中的会话需先停止工作再归档。上传、技能、MCP、目标、计划模式没有对应的真实入口，保持可见但禁用。
- 验收范围：74 项自动测试全部通过；隔离 DSH Web 实例实测工具行、原生菜单、本地历史、补全、添加菜单、会话新建与归档，以及输入法组字期间的按键保护和真实插入位置。Windows 桌面拼音候选窗与 Windows 桌面版未单独验收。
- 补充原生菜单和输入法组字期间的 `↑`、`↓`、`Tab`、`Esc` 回归测试。
- The paperclip opens the native reference picker without typing `@`; dismissal preserves the draft and only a selection inserts a reference. Added keyboard regressions for native menus and IME composition.

## [0.1.1](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.1.1) — 2026-12-04

- 显示名改为「输入助手 · 本地历史」，包名改为 `dsh-input-recall`，避开另一款社区插件的包名与加载标识。
- 旧版不能原位更新到新包名。按 README 卸载本项目旧版后再安装，DSH 会话和消息无需迁移。
- 补充中英文使用指南、真实界面截图、快捷键与排错；原生引用、历史和补全行为不变。

## [0.1.0](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.1.0) — 2026-12-04

- 在会话输入工具行增加原生引用入口，支持鼠标与键盘激活。
- 按会话提供本地历史与补全；已有草稿或附件时不启动方向键召回。
- 保留宿主的 `+`、`/` 和 `@` 菜单，不添加模型请求。
