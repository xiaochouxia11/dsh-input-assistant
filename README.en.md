# Input Assistant for DeepSeek Harness

[简体中文](README.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

Open the native file or conversation picker from the composer toolbar, recall earlier inputs, and complete repeated text locally. The native `+` and slash menus stay intact. No extra model requests or API key.

> Verified in isolated DSH 0.2.2-rc.5 Web: installation from both the GitHub tag and the release asset, plus the toolbar, native menus, history, and completion. Desktop is not separately verified; community marketplace listing is pending.

## Install and remove

Add `github:xiaochouxia11/dsh-input-assistant#v0.1.0` in the DeepSeek Harness plugin manager. Alternatively, add the `.tgz` file or download URL from the [v0.1.0 release](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.1.0), not the automatically generated source ZIP. If prompted, fully quit and reopen the desktop app. Disable or remove the plugin from the manager; no conversation data needs to be removed.

## Usage

- Select the paperclip in the composer toolbar, or focus it and press Enter or Space. It references files and conversations; it is not a file upload button.
- Press `↑` from a completely empty, attachment-free composer to recall earlier input. Use `↑` / `↓` to browse. Going forward past the newest entry returns to an empty composer. Existing drafts are not replaced by `↑`.
- Press `Tab` to accept an available completion, `Alt+↑/↓` to cycle candidates, or `Esc` to dismiss. Completion leaves shortcuts alone while a native menu or IME is active, or when the draft contains references or attachments.

History and completion use confirmed text-only messages from the current conversation's loaded chat. The plugin neither stores a separate copy nor sends messages to a model. Disabling the plugin leaves the original conversation unchanged. Avoid combining it with another composer extension that claims the same shortcuts unless you have tested the combination.

Independent community project, not affiliated with DeepSeek, OpenAI or Doubao. No third-party composer plugin is needed.

## Development

Node.js 22 or later: `npm ci`, then `npm test`. Automated tests do not replace a real desktop install and interaction check.
