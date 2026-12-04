# 更新记录 / Changelog

## [0.1.1](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.1.1) — 2026-12-04

- 显示名改为「输入助手 · 本地历史」，包名改为 `dsh-input-recall`，避开另一款社区插件的包名与加载标识。
- 旧版不能原位更新到新包名。按 README 卸载本项目旧版后再安装，DSH 会话和消息无需迁移。
- 补充中英文使用指南、真实界面截图、快捷键与排错；原生引用、历史和补全行为不变。

## [0.1.0](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.1.0) — 2026-12-04

- 在会话输入工具行增加原生引用入口，支持鼠标与键盘激活。
- 按会话提供本地历史与补全；已有草稿或附件时不启动方向键召回。
- 保留宿主的 `+`、`/` 和 `@` 菜单，不添加模型请求。
