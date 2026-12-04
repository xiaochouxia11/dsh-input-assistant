/**
 * dsh-input-assistant — client module.
 *
 * WHAT THIS ADDS, AND WHY IT LOOKS DIFFERENT FROM CODEX
 * Codex puts a `+` beside the composer that mixes three jobs: attach files,
 * pick a model, and run a quick action. DeepSeek Harness already has those in
 * its own places — the shipped `+` opens the command menu, `@` opens the
 * native file/session reference picker, and `/` holds commands and panel
 * shortcuts. Copying the Codex list would duplicate all three. So this plugin
 * keeps every native entry point untouched and only fills the two gaps the
 * harness leaves open:
 *
 *   1. A context control in the tool row whose single job is "reference
 *      something" — it types `@` for you and lets the NATIVE picker do the
 *      listing, so files, folders, drag-and-drop and session mentions behave
 *      exactly as the host implements them.
 *   2. Per-conversation input history under the composer: ↑ recalls what you
 *      already sent, ↓ walks forward and restores the draft you were writing,
 *      Tab completes the current line from that same local history, Alt+↑/↓
 *      cycles candidates, Esc ignores the suggestion.
 *
 * HARD BOUNDARIES
 * - Never touches the shipped `+` button, the `/` menu, drafts, chips or the
 *   input-trigger controller; it only *reads* the draft projection and calls
 *   the public `InputActions`.
 * - No network or separate message storage: history is derived from the
 *   current chat's loaded, confirmed plain-text user messages.
 * - No Tab interception when there is nothing to complete, and no key is
 *   touched while an IME composition or the `/` or `@` menu is open.
 * - The dock row renders `null` until it has something true to say.
 *
 * KEYBOARD PLUMBING
 * The composer's own keymap is attached to the Lexical editor in the bubble
 * phase (`installDraftKeymap`), so a capture-phase listener on the composer
 * card runs first and can stop an event before the host sees it. The editor
 * itself is `[data-composer-input]`; the card is `[data-composer-card]`.
 */
(function () {
  'use strict';

  // #region core
  /** Append a sent draft to the history, newest last, de-duplicated. */
  function pushHistory(entries, text, limit) {
    const value = typeof text === 'string' ? text.trim() : '';
    const base = Array.isArray(entries) ? entries : [];
    if (value === '' || value.length > 4000) return base.slice();
    const max = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 100;
    const next = base.filter((entry) => entry !== value);
    next.push(value);
    return next.length > max ? next.slice(next.length - max) : next;
  }

  /** Continuations of `draft` taken from history, most recent first. */
  function suggestFor(entries, draft, max) {
    const base = typeof draft === 'string' ? draft : '';
    const cap = Number.isFinite(max) && max > 0 ? Math.floor(max) : 5;
    if (!Array.isArray(entries) || base.trim() === '') return [];
    const out = [];
    for (let index = entries.length - 1; index >= 0 && out.length < cap; index -= 1) {
      const entry = entries[index];
      if (typeof entry !== 'string' || entry.length <= base.length) continue;
      if (entry.startsWith(base) === false) continue;
      out.push(entry.slice(base.length));
    }
    return out;
  }

  /** Read recent, durable human-authored, text-only rows from the loaded chat. */
  function confirmedHistory(nodes) {
    if (!Array.isArray(nodes)) return [];
    const newest = new Set();
    for (let i = nodes.length - 1; i >= 0 && newest.size < 100; i -= 1) {
      const node = nodes[i];
      if (!node || (node.kind !== 'user' && node.kind !== 'steering') ||
          typeof node.messageId !== 'string' || node.messageId === '' || node.source?.kind !== 'user' ||
          !Array.isArray(node.content) || !node.content.every(block => block?.type === 'text' && typeof block.text === 'string')) continue;
      const text = node.content.map(block => block.text).join('\n');
      if (text.length <= 4000 && text.trim() !== '') newest.add(text);
    }
    return Array.from(newest).reverse();
  }
  // #endregion core

  if (typeof window === 'undefined' || window.__ModuleLoader__ === undefined) return;

  window.__ModuleLoader__.load({
    id: 'dsh-input-assistant',
    factory(require) {
      const React = require('react');
      const h = React.createElement;

      const TIPS_KEY = 'dsh-input-assistant:v1:tips-off';
      const SLOT_LEFT = 'conversation.input.left';
      const SLOT_DOCK = 'conversation.composer.dock';

      const ZH = {
        context: '添加上下文',
        contextHint: '引用文件或会话（等同输入 @）',
        complete: '补全',
        keysTab: 'Tab',
        keysAlt: 'Alt+↑/↓',
        keysEsc: 'Esc',
        tick: '·',
        cycle: '切换',
        dismiss: '忽略',
        tipHistory: '↑ 调出历史输入',
        tipContext: '@ 引用文件 / 会话',
        tipCommand: '/ 命令与面板',
        tipClose: '不再提示',
      };
      const EN = {
        context: 'Add context',
        contextHint: 'Reference a file or conversation (same as typing @)',
        complete: 'Complete',
        keysTab: 'Tab',
        keysAlt: 'Alt+↑/↓',
        keysEsc: 'Esc',
        tick: '·',
        cycle: 'cycle',
        dismiss: 'dismiss',
        tipHistory: '↑ recalls earlier input',
        tipContext: '@ references a file or conversation',
        tipCommand: '/ commands and panels',
        tipClose: "Don't show again",
      };

      /** Follow the host locale, falling back to the browser language. */
      function copyOf(ctx) {
        let locale = '';
        try {
          const service = ctx.get('locale');
          const value = service !== undefined && service !== null ? service.getLocale() : undefined;
          if (typeof value === 'string') locale = value;
        } catch (error) {
          locale = '';
        }
        if (locale === '' && typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
          locale = navigator.language;
        }
        return /^zh/i.test(locale) ? ZH : EN;
      }

      function readFlag(key) {
        try {
          return window.localStorage.getItem(key) === '1';
        } catch (error) {
          return false;
        }
      }

      function writeFlag(key) {
        try {
          window.localStorage.setItem(key, '1');
        } catch (error) {
          /* ignored on purpose */
        }
      }

      const CSS = [
        // Theme tokens are the harness aliases (--dsw-alias-*), so the row
        // follows light/dark with the rest of the shell instead of guessing.
        '.dsh-input-assistant-dock{display:flex;align-items:center;gap:8px;min-width:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,rgba(120,120,120,.95));}',
        '.dsh-input-assistant-dock:empty{display:none;}',
        '.dsh-input-assistant-ctx{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,inherit);cursor:pointer;}',
        '.dsh-input-assistant-ctx:hover{background:color-mix(in srgb,var(--dsw-alias-label-secondary,#888) 14%,transparent);color:var(--dsw-alias-label-primary,inherit);}',
        '.dsh-input-assistant-ctx:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#0f766e);outline-offset:1px;}',
        '.dsh-input-assistant-ctx:disabled{opacity:.45;cursor:default;}',
        '.dsh-input-assistant-row{display:flex;align-items:center;gap:6px;min-width:0;max-width:100%;}',
        '.dsh-input-assistant-preview{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:pre;color:var(--dsw-alias-label-primary,inherit);max-width:42vw;}',
        '.dsh-input-assistant-kbd{font:inherit;font-size:11px;padding:0 4px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.3));border-radius:4px;color:var(--dsw-alias-label-secondary,inherit);}',
        '.dsh-input-assistant-sep{opacity:.55;}',
        '.dsh-input-assistant-close{padding:0 4px;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;cursor:pointer;}',
        '.dsh-input-assistant-close:hover{background:color-mix(in srgb,var(--dsw-alias-label-secondary,#888) 14%,transparent);}',
      ].join('\n');

      function installStyles() {
        if (typeof document === 'undefined') return;
        if (document.querySelector('style[data-dsh-input-assistant]') !== null) return;
        const style = document.createElement('style');
        style.dataset.dshInputAssistant = '';
        style.textContent = CSS;
        document.head.appendChild(style);
      }

      /** The composer card that contains this dock row. */
      function findCard(node) {
        if (node === null || node === undefined) return null;
        const dock = typeof node.closest === 'function' ? node.closest('[data-composer-dock]') : null;
        const scope = dock !== null ? dock.parentElement : node.parentElement;
        if (scope === null || scope === undefined) return null;
        return typeof scope.querySelector === 'function' ? scope.querySelector('[data-composer-card]') : null;
      }

      function editorOf(card) {
        return card === null ? null : card.querySelector('[data-composer-input]');
      }

      /** Is the collapsed caret inside the editor with nothing after it? */
      function caretAtEnd(editor) {
        const selection = window.getSelection();
        if (editor === null || selection === null || selection.rangeCount === 0 || selection.isCollapsed === false) return false;
        const range = selection.getRangeAt(0);
        if (editor.contains(range.startContainer) === false) return false;
        const after = document.createRange();
        after.selectNodeContents(editor);
        try {
          after.setStart(range.startContainer, range.startOffset);
        } catch (error) {
          return false;
        }
        return after.toString().trim() === '';
      }

      /** Is the caret on the editor's first rendered line? */
      function caretOnFirstLine(editor) {
        const selection = window.getSelection();
        if (editor === null || selection === null || selection.rangeCount === 0) return true;
        const range = selection.getRangeAt(0).cloneRange();
        range.collapse(true);
        const rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return true;
        const root = editor.getBoundingClientRect();
        const lineHeight = Number.parseFloat(window.getComputedStyle(editor).lineHeight);
        const step = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 20;
        return rect.top - root.top < step * 1.6;
      }

      /** Put the caret after the last character (Lexical reconciles the DOM selection). */
      function placeCaretAtEnd(editor) {
        const selection = window.getSelection();
        if (editor === null || selection === null) return;
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      function Paperclip() {
        return h(
          'svg',
          { width: 17, height: 17, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
          h('path', {
            d: 'M8.5 12.5 14 7a3.2 3.2 0 0 1 4.5 4.5l-7.4 7.4a5 5 0 0 1-7.1-7.1l7.4-7.4',
            stroke: 'currentColor',
            strokeWidth: 1.7,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }),
        );
      }

      /** Tool-row control: hands the request to the native reference picker. */
      function ContextButton(props) {
        const t = props.t !== undefined ? props.t : EN;
        const actions = props.inputActions;
        const ready = actions !== undefined && actions !== null;
        return h('button', {
          type: 'button',
          className: 'dsh-input-assistant-ctx',
          title: t.contextHint,
          'aria-label': t.context,
          disabled: !ready,
          onMouseDown: (event) => {
            // Preserve the editor's selection without activating on press.
            if (event.button === 0) event.preventDefault();
          },
          onClick: (event) => {
            if (!ready) return;
            try {
              if (actions.insertText('@', actions.captureInsertion())) {
                const card = event.currentTarget?.closest('[data-composer-card]');
                editorOf(card ?? null)?.focus({ preventScroll: true });
              }
            } catch (error) {
              console.warn('[dsh-input-assistant] cannot open the reference picker:', error);
            }
          },
        }, h(Paperclip));
      }

      /** Dock row: history recall plus the local completion hint. */
      function ComposerAssist(props) {
        const t = props.t !== undefined ? props.t : EN;
        const useChat = typeof props.useChat === 'function' ? props.useChat : () => undefined;
        const useInput = typeof props.useInput === 'function' ? props.useInput : () => undefined;
        const actions = props.inputActions;

        const snapshot = useInput((state) => state);
        const draft = snapshot !== null && snapshot !== undefined && typeof snapshot.draft === 'string' ? snapshot.draft : '';
        const phase = snapshot !== null && snapshot !== undefined && typeof snapshot.phase === 'string' ? snapshot.phase : 'plain';

        const nodes = useChat(state => state?.legacy?.nodes);
        const entries = confirmedHistory(nodes);
        const [pick, setPick] = React.useState(0);
        const [dismissed, setDismissed] = React.useState('');
        const [tipsOff, setTipsOff] = React.useState(() => readFlag(TIPS_KEY));
        const rootRef = React.useRef(null);

        const plainTextDraft = phase === 'plain' &&
          Array.isArray(snapshot?.attachmentIds) && snapshot.attachmentIds.length === 0 &&
          Array.isArray(snapshot?.occurrences) && snapshot.occurrences.length === 0;
        const pool = plainTextDraft ? suggestFor(entries, draft) : [];
        const poolKey = draft + '\u0000' + pool.join('\u0001');

        // Everything the capture-phase handlers need, refreshed on every render
        // so no key press ever reads a stale draft or list.
        const mem = React.useRef({
          entries: [], pool: [], pick: 0, draft: '', browse: null,
          dismissed: '', selfApplying: false, keyHandler: null, inputHandler: null,
        });
        mem.current.entries = entries;
        mem.current.pool = pool;
        mem.current.pick = pick;
        mem.current.draft = draft;
        mem.current.dismissed = dismissed;

        React.useEffect(() => {
          setPick(0);
        }, [poolKey]);

        // Esc suppresses the hint for exactly the draft it was pressed on; a
        // state copy is what re-renders the row (the ref alone would not).
        React.useEffect(() => {
          if (dismissed !== '' && dismissed !== draft) setDismissed('');
        }, [draft, dismissed]);

        React.useEffect(() => {
          mem.current.browse = null;
        }, [props.sessionId, phase]);

        function applyDraft(text) {
          if (actions === undefined || actions === null) return;
          mem.current.selfApplying = true;
          try {
            actions.setDraft(text);
          } catch (error) {
            mem.current.selfApplying = false;
            console.warn('[dsh-input-assistant] cannot restore a draft:', error);
            return;
          }
          mem.current.draft = text;
          if (mem.current.browse) mem.current.browse.expected = text;
          mem.current.dismissed = '';
          setDismissed('');
          window.requestAnimationFrame(() => {
            const editor = editorOf(findCard(rootRef.current));
            if (editor !== null) {
              try {
                editor.focus({ preventScroll: true });
              } catch (error) {
                /* focus is a best effort */
              }
              placeCaretAtEnd(editor);
            }
          });
          // React may flush the draft's `input` event after the frame; keep the
          // programmatic-edit guard up briefly so it cannot cancel a recall.
          window.setTimeout(() => {
            mem.current.selfApplying = false;
          }, 180);
        }

        function accept(suffix) {
          if (actions === undefined || actions === null) return false;
          try {
            const span = actions.captureInsertion();
            if (actions.insertText(suffix, span) !== true) return false;
            mem.current.dismissed = '';
            setDismissed('');
            return true;
          } catch (error) {
            console.warn('[dsh-input-assistant] completion failed:', error);
            return false;
          }
        }

        function onKeyDown(event) {
          if (phase !== 'plain' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
          const card = findCard(rootRef.current);
          const editor = editorOf(card);
          if (editor === null) return;
          const target = event.target;
          const inside = target === editor || (typeof Node !== 'undefined' && target instanceof Node && editor.contains(target));
          if (inside === false) return;
          // An open `/` or `@` menu owns the arrows, Tab and Escape.
          if (card.querySelector('[role="listbox"]') !== null) return;

          const state = mem.current;
          const key = event.key;
          const alt = event.altKey === true;
          const plain = event.ctrlKey !== true && event.metaKey !== true && event.shiftKey !== true;
          const suppress = () => {
            event.preventDefault();
            event.stopPropagation();
          };

          if (key === 'Tab' && plain && alt === false) {
            const list = state.pool;
            if (list.length === 0) return;
            if (state.dismissed !== '' && state.dismissed === state.draft) return;
            if (caretAtEnd(editor) === false) return;
            const suffix = list[state.pick % list.length];
            if (typeof suffix !== 'string' || suffix === '') return;
            if (accept(suffix)) suppress();
            return;
          }

          if (key === 'Escape' && plain && !alt) {
            if (state.draft.trim() === '' || state.pool.length === 0) return;
            suppress();
            state.dismissed = state.draft;
            setDismissed(state.draft);
            setPick(0);
            return;
          }

          if (alt && plain && (key === 'ArrowDown' || key === 'ArrowUp')) {
            const list = state.pool;
            if (list.length === 0) return;
            suppress();
            const step = key === 'ArrowDown' ? 1 : -1;
            const next = (state.pick + step + list.length) % list.length;
            state.pick = next;
            setPick(next);
            return;
          }

          if (alt === false && plain && (key === 'ArrowUp' || key === 'ArrowDown')) {
            if (!plainTextDraft) return;
            // A host-side edit (e.g. a toolbar insertion) may not emit DOM input.
            if (state.browse && state.draft !== state.browse.expected) state.browse = null;
            const list = state.browse?.entries ?? state.entries;
            if (key === 'ArrowUp') {
              if (list.length === 0) return;
              if (state.browse === null || state.browse === undefined) {
                if (state.draft !== '') return;
                suppress();
                state.browse = { index: list.length - 1, initial: '', expected: '', entries: list };
              } else {
                if (state.browse.index <= 0) {
                  suppress();
                  return;
                }
                suppress();
                state.browse.index -= 1;
              }
              const text = list[state.browse.index];
              if (typeof text === 'string') applyDraft(text);
              return;
            }
            if (state.browse === null || state.browse === undefined) return;
            suppress();
            if (state.browse.index >= list.length - 1) {
              const initial = typeof state.browse.initial === 'string' ? state.browse.initial : '';
              state.browse = null;
              applyDraft(initial);
              return;
            }
            state.browse.index = Math.min(state.browse.index + 1, list.length - 1);
            const text = list[state.browse.index];
            if (typeof text === 'string') applyDraft(text);
          }
        }

        function onInput(event) {
          if (mem.current.selfApplying && event.isTrusted !== true) return;
          mem.current.browse = null;
          if (mem.current.dismissed !== '') {
            mem.current.dismissed = '';
            setDismissed('');
          }
        }

        mem.current.keyHandler = onKeyDown;
        mem.current.inputHandler = onInput;

        React.useEffect(() => {
          const root = rootRef.current;
          if (root === null) return undefined;
          const card = findCard(root);
          if (card === null) return undefined;
          const key = (event) => {
            const handler = mem.current.keyHandler;
            if (typeof handler === 'function') handler(event);
          };
          const input = (event) => {
            const handler = mem.current.inputHandler;
            if (typeof handler === 'function') handler(event);
          };
          card.addEventListener('keydown', key, true);
          card.addEventListener('input', input, true);
          return () => {
            card.removeEventListener('keydown', key, true);
            card.removeEventListener('input', input, true);
          };
        }, [props.sessionId]);

        const suggesting = pool.length > 0 && dismissed !== draft;
        const tips = tipsOff === false && entries.length > 0 && draft.trim() === '';
        if (suggesting === false && tips === false) {
          return h('div', { ref: rootRef, className: 'dsh-input-assistant-dock', 'data-dsh-input-assistant': '' });
        }

        const children = [];
        if (suggesting) {
          const suffix = pool[pick % pool.length];
          // A suffix can carry a leading space or a line break; show it as one
          // readable line while the title keeps the exact characters.
          const oneLine = suffix.replace(/\r?\n/g, ' ⏎ ');
          const preview = oneLine.length > 90 ? oneLine.slice(0, 90) + '…' : oneLine;
          children.push(
            h('div', { className: 'dsh-input-assistant-row', key: 'suggest' },
              h('span', { className: 'dsh-input-assistant-preview', title: suffix }, '→ ' + preview),
              h('span', { className: 'dsh-input-assistant-sep' }, t.tick),
              h('kbd', { className: 'dsh-input-assistant-kbd' }, t.keysTab),
              h('span', null, t.complete),
              h('span', { className: 'dsh-input-assistant-sep' }, t.tick),
              h('kbd', { className: 'dsh-input-assistant-kbd' }, t.keysAlt),
              h('span', null, t.cycle + ' ' + String((pick % pool.length) + 1) + '/' + String(pool.length)),
              h('span', { className: 'dsh-input-assistant-sep' }, t.tick),
              h('kbd', { className: 'dsh-input-assistant-kbd' }, t.keysEsc),
              h('span', null, t.dismiss),
            ),
          );
        } else if (tips) {
          children.push(
            h('div', { className: 'dsh-input-assistant-row', key: 'tips' },
              h('span', null, t.tipHistory),
              h('span', { className: 'dsh-input-assistant-sep' }, t.tick),
              h('span', null, t.tipContext),
              h('span', { className: 'dsh-input-assistant-sep' }, t.tick),
              h('span', null, t.tipCommand),
              h('button', {
                type: 'button',
                className: 'dsh-input-assistant-close',
                title: t.tipClose,
                'aria-label': t.tipClose,
                onClick: () => {
                  writeFlag(TIPS_KEY);
                  setTipsOff(true);
                },
              }, '×'),
            ),
          );
        }

        return h('div', { ref: rootRef, className: 'dsh-input-assistant-dock', 'data-dsh-input-assistant': '' }, children);
      }

      return {
        inject: ['slots'],
        apply(ctx) {
          installStyles();
          const t = copyOf(ctx);
          const disposers = [];
          let disposed = false;
          const track = (value) => {
            if (typeof value === 'function') disposers.push(value);
            return value;
          };

          try {
            track(ctx.slots.inject(SLOT_LEFT, () => ctx.slots.register(
              { name: SLOT_LEFT, id: 'dsh-input-assistant:context', order: 20 },
              (props) => h(ContextButton, Object.assign({}, props, { t })),
            )));
          } catch (error) {
            console.error('[dsh-input-assistant] tool-row control failed to register:', error);
          }

          try {
            // `sessionId` is part of this slot's standard props (verified live
            // through the client Slot inspector), so no registration-level
            // inject is needed; `t` rides in through the render closure.
            track(ctx.slots.inject(SLOT_DOCK, () => ctx.slots.register(
              { name: SLOT_DOCK, id: 'dsh-input-assistant:assist', order: 10 },
              (props) => h(ComposerAssist, Object.assign({}, props, { t })),
            )));
          } catch (error) {
            console.error('[dsh-input-assistant] composer assist failed to register:', error);
          }

          const dispose = () => {
            if (disposed) return;
            disposed = true;
            for (const off of disposers.splice(0)) {
              try {
                off();
              } catch (error) {
                console.warn('[dsh-input-assistant] dispose step failed:', error);
              }
            }
          };
          if (typeof ctx.on === 'function') ctx.on('dispose', dispose);
          if (typeof ctx.effect === 'function') {
            try {
              ctx.effect(() => dispose);
            } catch (error) {
              /* older hosts only expose ctx.on */
            }
          }
        },
      };
    },
  });
})();
