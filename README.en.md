# Input Assistant · Local History

[简体中文](README.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

Open the native file or conversation picker from the composer toolbar, recall earlier inputs, and complete repeated text locally. The native `+` and slash menus stay intact. No extra model requests or API key.

> **v0.2.5 fix:** The Add menu now fully resets submenu and search state on close or session switch; outside pointerdown closes it in the capture phase; height is capped at `min(440px, 50vh)` so it cannot cover its trigger. 125 automated tests and isolated UI checks pass. The v0.2.4 capability-chip baseline is unchanged.
>
> **Verification for v0.2.4:** 125 automated tests pass; six real React/Lexical editor checks pass; real Host logs confirm `ffmpeg-skill` body injection, skill reads, ffprobe/ffmpeg exit 0, and successful read-only `eac_status`/`eac_library_list` calls. Codex used the same skill and the same underlying EAC backend; the two implementations are different carriers, not two independent backends. Public market indexing is still external.

## v0.2.3: historical fixes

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

## v0.2.4: capability chips and real comparison

v0.2.4 ships the changes below; the ordinary text gestures and management-only entries in v0.2.3 remain the historical baseline.

- **Plugin-owned atomic references:** skills and adapted plugins can be inserted as this plugin's own atomic reference chips, using a distinct reference source and serialization codec. They do not impersonate native host skill chips or Codex chips. A skill chip serializes to ` 使用 /name ` at submission, retaining the host's skill text gesture; a visible chip does not prove that a skill body has loaded.
- **Explicit plugin adapters and exact tools:** eight plugins are explicitly mapped: `dsh-ffmpeg`, `dsh-remotion`, `dsh-image-gen`, `@copylee/dsh-office`, `dsh-config-manager`, `dsh-undo-savepoint`, `dsh-design-studio`, and `eac-design-world`. The EAC adapter covers only three read-only tools: `eac_status`, `eac_library_list`, and `eac_library_read`; it does not cover all EAC capabilities. Only individually listed tool names are checked through `tools.executable(name, agent)` for the current session's Agent. Ownership is not guessed from package or tool-name prefixes, and this does not imply support for every feature of those plugins.
- **Revalidation at submission:** references retain their session and selection data; serialization reloads the current catalog. The skill must still exist, and selected plugin tool names and descriptions must remain available and match; otherwise serialization is rejected. Plugin references serialize to a task request listing exact tools, not direct execution. They do not force invocation or bypass arguments, permissions, confirmations, or the host's per-step admission rules.
- **Owner-state submission guard:** serialization first yields one microtask to accommodate publication of the host's `sending` state. It then rechecks, after every `await`, that the owning composer is sending, contains the matching occurrence, and retains the same session scope and input facade identities. This protects the standard workspace-migration path; it is not general caller authentication and does not guarantee arbitrary concurrent-copy scenarios.
- **Unknown capabilities stay disabled:** unmapped plugins and plugins with no executable tools for the current Agent cannot be selected as capabilities. A separate management entry remains available; opening management is not successful capability selection or invocation.

Release verification snapshot: the full automated suite passed **125/125**; syntax checks, diff checks and independent review passed. **Six normal-path real UI checks passed**, including coexistence of skill and exact-package `dsh-ffmpeg` plugin chips, deleting one chip while preserving text on both sides, continued typing after focus restoration, and interception of the submission codec's serialized request to `/api/session/prompt`, with `pageerror=[]`. Separate checks confirmed that submitting an old chip after workspace A→B migration, and after refreshing in B, is explicitly rejected while preserving the draft, with zero prompt captures (`captures=0`). Normal-path requests in that isolated editor regression were aborted before leaving the browser; that regression alone contains no LLM request or execution evidence. Separate Host-log evidence from later real submissions follows and must not be confused with the earlier abort checks. Versions, installation targets and market metadata are now v0.2.4.

- **Real skill execution:** after selecting the `ffmpeg-skill` chip in the real DSH picker and submitting the read-only version task, Host log seq 12 contains the complete `<skill_content name="ffmpeg-skill">` injection; seq 22/24 records an actual read of the skill instructions and its successful result. Complete version commands at seq 54/57 (ffprobe) and seq 78/81 (ffmpeg) both exited 0 and reported `N-128909-g604ef3784d-20261114`, matching the Codex read-only version task using the same skill. The additional doctor probe failed with a temporary `e.srt` write `PermissionError` and inner exit 1: **that probe failed**. An outer job exit 0 does not make doctor successful and does not invalidate the later complete version-command evidence.
- **Real EAC read-only calls:** the plugin chip serialized to an exact tool list. Host log seq 20–23 verifies calls and successful results (`isError=false`) for `eac_status {}` and `eac_library_list {"kind":"template","limit":5}`. Results were projects=0, jobs=0 and library total=684, with the first five IDs `05-cel-boil`, `03-isometric`, `01-flat-vector`, `02-line-art`, and `04-3d-render`, matching the Codex comparison. These are **different carriers using the same underlying EAC backend**, not an equivalence test of two independent backends. This run did not exercise `eac_library_read`, writes, production jobs, rendering, exports or paid media capabilities.

This evidence covers only the skill version task and EAC read-only comparison above. It does not establish complete Codex equivalence for every plugin, guarantee that a model will invoke selected tools, or broaden the owner-state guard's authentication boundary.

## Preview

The paperclip is beside the workspace permission control; the native `+` remains available.

![DSH composer toolbar with the paperclip beside the permission control](assets/composer-toolbar.png)

Open **＋ Add** to see the current profile’s installed plugins and the session’s skills first; **All plugins / All skills** opens the complete list. This screenshot uses an isolated test profile.

![DSH Add menu with inline installed plugins and skills](assets/add-menu-inline.png)

When a draft matches an earlier input, the remainder appears beneath the composer. This screenshot uses synthetic test data.

![Local completion with Tab, Alt-arrow and Escape shortcuts](assets/local-completion.png)

## Install and remove

Add `github:xiaochouxia11/dsh-input-assistant#v0.2.5` in the DeepSeek Harness plugin manager. Alternatively, add `dsh-input-recall-0.2.5.tgz` or its download URL from the [v0.2.5 release](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.2.5), not the automatically generated source ZIP. The previous [v0.2.4 release](https://github.com/xiaochouxia11/dsh-input-assistant/releases/tag/v0.2.4) remains available. If prompted, fully quit and reopen the desktop app. Disable or remove the plugin from the manager; no conversation data needs to be removed.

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
- **What is in the v0.2.4 Add menu?** v0.2.4 opens with the current profile’s installed plugins and the session’s skills inline, plus All plugins / All skills drill-downs, Reference, Model, Reasoning, Status, Schedules, New session, Fork session, and Archive session. Skills and eight explicitly adapted plugins insert draft-internal atomic chips; skill chips serialize to native text gestures at submission, plugin chips serialize to exact-tool task requests. Unmapped plugins stay disabled as capabilities but keep a separate management entry. Plugins/Schedules are enabled only when the host registers the corresponding main panel. Upload, MCP, Goals, and Plan mode stay disabled until reliable entry points exist. Stop active work before archiving a running session.
- **Not in the public marketplace:** The public index may still lag; use a GitHub installation method above. The repository’s `market/plugins.json` is a manually addable local catalog source, not proof of public listing.

## Development and verification

With Node.js 22 or later and development dependencies available, run `npm test`; use `npm ci` when preparing a new development environment. v0.2.4’s 125 automated tests, real UI and Host evidence are consolidated above under “v0.2.4: capability chips and real comparison”; the 103-test v0.2.3 result is the historical baseline. Automated coverage does not establish compatibility with every host version or replace per-tool acceptance.
