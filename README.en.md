# Input Assistant · Local History

[简体中文](README.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

Open the native file or conversation picker from the composer toolbar, recall earlier inputs, and complete repeated text locally. The native `+` and slash menus stay intact. No extra model requests or API key.

> **Verification for v0.2.2:** 76 automated tests pass; an isolated DSH 0.2.2-rc.5 Web profile and Windows Desktop DSH exercised the toolbar, native menus, history, completion, inline installed-plugin/skill previews, drill-down lists, and skill insertion. The desktop host needs a plugin reload for its routes; the plugin is not listed in the community marketplace.

## v0.2.3: fixes and verification scope

v0.2.3 addresses catalog and menu reliability. The following evidence belongs to this version, not to v0.2.2's historical verification.

- **Full-catalog search:** the root menu shows a short preview when unfiltered, but searches all plugins/skills by name, ID and description when a query is present.
- **Current-profile identity:** the plugin catalog uses the host-injected `profileContext.dir`, not source location, environment variables or another profile. An unavailable catalog reports an error rather than pretending to be empty.
- **Recoverable menu feedback:** loading, empty and failed catalogs have distinct states and retry; malformed responses are rejected and stale results are ignored after dismissal or a session change. Keyboard selection skips disabled entries and scrolls into view. Plugin IDs matching action IDs still open plugin management.
- **Native skill gesture and draft protection:** insertion uses the captured caret or selection and the native `/skill-name ` gesture. At the start of a line, a prose prefix such as `Use /ffmpeg-skill ` avoids collisions with host commands. A changed draft revision or session rejects the stale insertion. This is ordinary text with native gesture semantics, **not an atomic skill chip**, and it does not send a message.
- **Management is not invocation:** an installed-plugin entry only opens management. It does not enable its tools, select capabilities for this message, or invoke them.

Verified scope and evidence limits:

- 103 automated tests and syntax checks pass; independent code review passed. These do not replace real React/Lexical or lifecycle verification.
- Real-page QA passed **11/11**, covering full search across 94 skills, caret/selection insertion, keyboard interaction, native-menu cooperation, ID collisions and error recovery. The lead reviewed root-menu and mid-draft insertion screenshots without overflow. Auxiliary cases use explicitly mocked catalogs: `status`/`model` skill candidates verify command-name collision avoidance, 32 skills exercise keyboard scrolling, and an injected 503 is removed before retrying the real backend. They run in the real React/Lexical UI, but do not represent an actual backend outage or a completed model request.
- No model request was sent in this round. Host skill-body loading after message submission has not been demonstrated; source contracts and visible decoration are not substitutes for that evidence.

## Preview

The paperclip is beside the workspace permission control; the native `+` remains available.

![DSH composer toolbar with the paperclip beside the permission control](assets/composer-toolbar.png)

Open **＋ Add** to see the current profile’s installed plugins and the session’s skills first; **All plugins / All skills** opens the complete list. This screenshot uses an isolated test profile.

![DSH Add menu with inline installed plugins and skills](assets/add-menu-inline.png)

When a draft matches an earlier input, the remainder appears beneath the composer. This screenshot uses synthetic test data.

![Local completion with Tab, Alt-arrow and Escape shortcuts](assets/local-completion.png)

## Install and remove

Add `github:xiaochouxia11/dsh-input-assistant#v0.2.3` in the DeepSeek Harness plugin manager. Alternatively, add `dsh-input-recall-0.2.3.tgz` or its download URL from the [v0.2.3 release](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.2.3), not the automatically generated source ZIP. The existing [v0.2.2 release](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.2.2) remains available. If prompted, fully quit and reopen the desktop app. Disable or remove the plugin from the manager; no conversation data needs to be removed.

## Migrate from this project's v0.1.0

The new release is displayed as “Input Assistant · Local History” and has package ID `dsh-input-recall`. The old entry cannot update across that package rename. Verify that your old entry came from `xiaochouxia11/dsh-input-assistant`, remove only that entry, and then install the new release. Follow any restart prompt; do not enable both versions together.

DSH continues to own your conversation history. There is nothing to export or migrate. The old tag and release asset remain available.

## Usage

- Select the paperclip in the composer toolbar, or focus it and press Enter or Space. It references files and conversations; it is not a file upload button.
- Press `↑` from a completely empty, attachment-free composer to recall earlier input. Use `↑` / `↓` to browse. Going forward past the newest entry returns to an empty composer. Existing drafts are not replaced by `↑`.
- Press `Tab` to accept an available completion, `Alt+↑/↓` to cycle candidates, or `Esc` to dismiss. Completion leaves shortcuts alone while a native menu or IME is active, or when the draft contains references or attachments.

History and completion use confirmed text-only messages from the current conversation's loaded chat. The plugin neither stores a separate copy nor sends messages to a model. Disabling the plugin leaves the original conversation unchanged. Avoid combining it with another composer extension that claims the same shortcuts unless you have tested the combination.

Independent community project, not affiliated with DeepSeek, OpenAI or Doubao. No third-party composer plugin is needed.

## Verify your installation

1. Open a conversation and look for the paperclip below the input field. The native `+` button should still be present. Open the reference picker and close it with `Esc`.
2. In a conversation with an earlier text-only message of your own, clear the composer and remove draft attachments. Press `↑` to recall your input, then `↓` past the newest item to return to an empty composer.
3. Type the beginning of a previous message. When a suggestion appears, press `Tab` to insert the remainder. This does not send the message.

## Troubleshooting

- **No paperclip:** Verify that the plugin is enabled in the current DSH profile. Restart when prompted; on Desktop, make sure the app has fully exited before reopening it.
- **No recall:** A non-empty draft, even whitespace, will not be replaced on the first `↑`. Only confirmed text-only messages loaded in the current conversation are eligible.
- **Another plugin uses the same name:** Check the repository owner (`xiaochouxia11`). Release `v0.1.0` shares its internal package name with another marketplace plugin; avoid installing both in one profile. The legacy release remains available for existing users.
- **No reference candidates:** The paperclip uses DSH’s native reference results. If typing `@` also yields nothing, check which workspace files or other conversations are available in this session. The plugin does not scan files on its own.
- **What is in the published v0.2.2 Add menu?** v0.2.2 opens with the current profile’s installed plugins and the session’s skills inline, plus All plugins / All skills drill-downs, Reference, Model, Reasoning, Status, Schedules, New session, Fork session, and Archive session. Installed plugins show friendly names and a one-line description; Skills insert “Use the <name> skill:” into the composer. Plugins/Schedules are enabled only when the host registers the corresponding main panel. Upload, MCP, Goals, and Plan mode stay disabled until reliable entry points exist. Stop active work before archiving a running session.
- **Not in the marketplace:** This project is not listed yet. Use a GitHub installation method above.

## Development and verification

With Node.js 22 or later and development dependencies available, run `npm test`; use `npm ci` when preparing a new development environment. The 76-test v0.2.2 result is a historical baseline. Current v0.2.3 evidence and its limits are consolidated above under “v0.2.3: fixes and verification scope”. Automated coverage does not establish compatibility with every host version or replace the unexecuted model-submission verification.
