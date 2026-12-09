/**
 * dsh-input-recall — client module.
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
 *      something" — it opens the native picker without inserting a trigger
 *      into the draft.
 *   2. Per-conversation input history under the composer: ↑ recalls what you
 *      already sent, ↓ walks forward and restores the draft you were writing,
 *      Tab completes the current line from that same local history, Alt+↑/↓
 *      cycles candidates, Esc ignores the suggestion.
 *
 * HARD BOUNDARIES
 * - Uses the host's session-scoped picker and public input actions without
 *   replacing the shipped `+` button or `/` menu.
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

  // #region host-adapter
  /** Real 0.2.2 session model directory; no composer submission or private popup access. */
  function createHostAdapter(services) {
    const bindingFor = id => services?.sessions?.binding?.(id);
    const available = id => typeof id === 'string' && bindingFor(id) !== undefined &&
      services?.sessions?.subagentAddress?.(id) === undefined &&
      typeof services?.modelDirectories?.directoryFor === 'function';
    const rowId = (...parts) => JSON.stringify(parts);
    const pickedId = option => typeof option === 'string' ? option : option?.id;
    const routes = state => (Array.isArray(state?.groups) ? state.groups : []).flatMap(provider =>
      typeof provider?.id === 'string' && Array.isArray(provider.models)
        ? provider.models.filter(model => typeof model?.id === 'string').map(model => ({ provider, model })) : []);
    const currentRoute = state => routes(state).find(({ provider, model }) =>
      provider.id === state.current?.provider && model.id === state.current?.model);
    const efforts = model => (Array.isArray(model?.reasoning?.efforts) ? model.reasoning.efforts : [])
      .filter(effort => typeof effort?.id === 'string');
    function checkAbort(signal) {
      if (signal?.aborted) throw new Error('model operation aborted');
    }
    async function loaded(id, signal) {
      checkAbort(signal);
      if (!available(id)) throw new Error('model capability unavailable');
      const binding = bindingFor(id);
      const directory = services.modelDirectories.directoryFor(id);
      await directory.load();
      checkAbort(signal);
      if (!available(id) || bindingFor(id) !== binding) throw new Error('session unavailable');
      const state = directory.store.getSnapshot();
      if (state?.status !== 'ready' && state?.status !== 'selecting') throw new Error(state?.error || 'model directory unavailable');
      return { directory, state };
    }
    async function commit(directory, selection) {
      const result = await directory.select(selection);
      if (!result?.ok) throw new Error(result?.error ? result.error.code + ': ' + result.error.message : 'model selection unavailable');
      return result;
    }
    return {
      available,
      async modelOptions(id, signal) {
        const { state } = await loaded(id, signal);
        return routes(state).map(({ provider, model }) => ({
          id: rowId(provider.id, model.id), label: model.name || model.id,
          group: { name: provider.id, label: provider.name || provider.id },
          active: state.current?.provider === provider.id && state.current?.model === model.id,
        }));
      },
      async reasoningOptions(id, signal) {
        const { state } = await loaded(id, signal);
        const route = currentRoute(state);
        if (!route) return [];
        const effortId = state.current?.reasoningEffort ?? route.model.reasoning?.defaultEffort;
        return efforts(route.model).map(effort => ({
          id: rowId(route.provider.id, route.model.id, effort.id),
          label: effort.name || effort.id, ...(effort.description ? { detail: effort.description } : {}),
          active: effortId === effort.id,
        }));
      },
      async selectModel(id, option, signal) {
        const { directory, state } = await loaded(id, signal);
        const route = routes(state).find(({ provider, model }) => rowId(provider.id, model.id) === pickedId(option));
        if (!route) throw new Error('selected model unavailable');
        const same = state.current?.provider === route.provider.id && state.current?.model === route.model.id;
        const effort = same ? state.current.reasoningEffort ?? route.model.reasoning?.defaultEffort : route.model.reasoning?.defaultEffort;
        if (effort !== undefined && !efforts(route.model).some(level => level.id === effort)) throw new Error('selected effort unavailable');
        return commit(directory, { provider: route.provider.id, model: route.model.id,
          ...(effort === undefined ? {} : { reasoningEffort: effort }) });
      },
      async selectReasoning(id, option, signal) {
        const { directory, state } = await loaded(id, signal);
        const route = currentRoute(state);
        const effort = route && efforts(route.model).find(level =>
          rowId(route.provider.id, route.model.id, level.id) === pickedId(option));
        if (!effort) throw new Error('selected effort unavailable');
        return commit(directory, { provider: route.provider.id, model: route.model.id, reasoningEffort: effort.id });
      },
      async readStatus(id, signal) {
        checkAbort(signal);
        const binding = bindingFor(id);
        const row = services?.sessions?.list?.getSnapshot?.()?.byId?.[id];
        const workspace = services?.workspaces?.list?.getSnapshot?.()?.items?.find(item => item.sessionIds?.includes(id));
        const permissions = binding?.session?.projections?.faceOf('permissions').getSnapshot();
        const projected = binding?.session?.projections?.faceOf('modelSelection').getSnapshot();
        const result = { sessionId: id, cwd: row?.cwd, workspace: workspace?.path ?? row?.cwd,
          workspaceTitle: workspace?.title, workspaceId: workspace?.workspaceId, permission: permissions?.currentValue,
          current: projected?.next ?? undefined, lastUsed: projected?.lastUsed ?? undefined };
        if (available(id)) {
          const { state } = await loaded(id, signal);
          const route = currentRoute(state);
          const effort = state.current?.reasoningEffort ?? route?.model?.reasoning?.defaultEffort;
          result.current = state.current;
          result.modelLabel = route?.model.name;
          result.reasoningEffort = efforts(route?.model).find(level => level.id === effort)?.name ?? effort;
        }
        return result;
      },
    };
  }
  // #endregion host-adapter

  // #region navigation-adapter
  /** Navigation only: never initialize, submit, clear or migrate a draft. Archive confirmation belongs to the caller. */
  function createNavigationAdapter(services) {
    const bindingFor = id => services?.sessions?.binding?.(id);
    const bound = id => typeof id === 'string' && id !== '' && bindingFor(id) != null &&
      services?.sessions?.subagentAddress?.(id) == null;
    function workspaceFor(id) {
      const items = services?.workspaces?.list?.getSnapshot?.()?.items;
      return (Array.isArray(items) ? items : []).find(item =>
        typeof item?.workspaceId === 'string' && item.workspaceId !== '' &&
        Array.isArray(item.sessionIds) && item.sessionIds.includes(id))?.workspaceId;
    }
    function capabilities(id) {
      const normal = bound(id);
      const ui = services?.uiWorkspace;
      return {
        newSession: normal && workspaceFor(id) !== undefined && typeof ui?.startSession === 'function',
        forkSession: normal && typeof ui?.forkSession === 'function',
        archiveSession: normal && typeof ui?.archiveSession === 'function',
      };
    }
    return {
      capabilities,
      async run(action, id) {
        if (!['newSession', 'forkSession', 'archiveSession'].includes(action) || !capabilities(id)[action]) {
          throw new Error('navigation capability unavailable');
        }
        const binding = bindingFor(id);
        const ui = services.uiWorkspace;
        let result;
        if (action === 'newSession') {
          // Omitting options preserves the reusable blank's existing draft.
          ui.startSession(workspaceFor(id));
        } else if (action === 'forkSession') {
          result = await ui.forkSession(id, undefined, { allowMigration: false });
        } else {
          // A running-session refusal is propagated; never retry with stopActivity.
          await ui.archiveSession(id);
        }
        // A successful archive intentionally releases the current main binding; do not
        // turn that expected lifecycle transition into a failure or retry.
        if (action !== 'archiveSession' && (!bound(id) || bindingFor(id) !== binding)) throw new Error('session unavailable');
        return result;
      },
    };
  }
  // #endregion navigation-adapter

  // #region panel-adapter
  function createPanelAdapter({ slots, layout, pluginNavigation } = {}) {
    const ids = ['plugins', 'schedules'];
    function capabilities() {
      let entries = [];
      try { entries = slots?.entries?.('main'); } catch { /* slot service unavailable */ }
      const has = id => Array.isArray(entries) && entries.some(entry => entry?.options?.key === id);
      const canSelect = typeof layout?.selectPanel === 'function';
      return {
        plugins: has('plugins') && (canSelect || typeof pluginNavigation?.openList === 'function'),
        schedules: has('schedules') && canSelect,
      };
    }
    return {
      capabilities,
      run(id) {
        if (!ids.includes(id) || !capabilities()[id]) throw new Error('Host panel unavailable');
        if (id === 'plugins' && typeof pluginNavigation?.openList === 'function') return pluginNavigation.openList();
        return layout.selectPanel(id);
      },
      openBundle(id) {
        if (typeof id !== 'string' || id === '') throw new Error('Invalid plugin id');
        if (typeof pluginNavigation?.openBundle === 'function') return pluginNavigation.openBundle(id);
        if (capabilities().plugins) return this.run('plugins');
        throw new Error('Host plugin page unavailable');
      },
    };
  }
  // #endregion panel-adapter

  // #region capability-selection
  const SELECTION_SOURCE = 'input-assistant-selection';
  const skillName = name => typeof name === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
  function exactTools(item) {
    return Array.isArray(item?.tools) ? item.tools.filter(tool => typeof tool?.name === 'string' && /^[A-Za-z0-9_-]+$/.test(tool.name) && typeof tool.description === 'string').map(tool => ({ name: tool.name, description: tool.description })) : [];
  }
  function callablePlugin(item) {
    return item?.callable === true && item.status === 'callable' && exactTools(item).length > 0;
  }
  function selectionData(item, sessionId) {
    if (typeof sessionId !== 'string' || !sessionId) throw new Error('Selection session unavailable');
    if (item.kind === 'skill' && skillName(item.label)) return { kind: 'skill', id: item.label, label: item.label, sessionId };
    if (item.kind === 'plugin' && callablePlugin(item)) return { kind: 'plugin', id: item.id, label: item.label, sessionId, tools: exactTools(item) };
    throw new Error('Capability selection unavailable');
  }
  function parseSelection(ref) {
    const data = JSON.parse(ref);
    if (!data || !['skill', 'plugin'].includes(data.kind) || typeof data.id !== 'string' || !data.id || typeof data.label !== 'string' || !data.label || typeof data.sessionId !== 'string' || !data.sessionId || (data.kind === 'skill' && (!skillName(data.id) || data.id !== data.label))) throw new Error('Invalid capability selection');
    if (data.kind === 'plugin' && (!exactTools(data).length || exactTools(data).length !== data.tools.length)) throw new Error('Invalid plugin tools');
    return data;
  }
  function selectionClipboard(ref) {
    const data = parseSelection(ref);
    return data.kind === 'skill' ? '/' + data.id : '[' + data.label + ']';
  }
  // #endregion capability-selection

  // #region composer-commands
  function copyText(copy, key, fallback) {
    return typeof copy?.[key] === 'string' && copy[key] !== '' ? copy[key] : fallback;
  }

  function addGroups(copy, capabilities) {
    const panels = capabilities?.panels ?? {};
    const unavailable = copyText(copy, 'unavailable', 'Host capability unavailable');
    const panel = (id, panelId) => ({ id, label: copyText(copy, id, id), kind: 'panel', panel: panelId,
      available: panels[panelId] === true, reason: unavailable });
    return [
      { id: 'context', label: copyText(copy, 'groupContext', 'Context'), items: [
        { id: 'reference', label: copyText(copy, 'reference', 'Reference file or session'), kind: 'reference', available: capabilities?.hasSessions === true, reason: unavailable },
        { id: 'upload', label: copyText(copy, 'upload', 'Upload attachment'), kind: 'native-upload', available: capabilities?.hasUpload === true, reason: copyText(copy, 'uploadHint', 'Use the native attachment control') },
      ] },
      { id: 'capability', label: copyText(copy, 'groupCapability', 'Capabilities'), items: [
        { id: 'skills', label: copyText(copy, 'skills', 'Skills'), kind: 'skills', available: capabilities?.hasSkills === true, reason: copyText(copy, 'skillsHint', unavailable) },
        { id: 'plugins', label: copyText(copy, 'plugins', 'Plugins'), kind: 'plugins', available: capabilities?.hasPlugins === true, reason: copyText(copy, 'pluginsHint', unavailable) },
        panel('mcp', 'mcp'), panel('goals', 'goals'), panel('plans', 'plans'), panel('schedules', 'schedules'),
      ] },
      { id: 'status', label: copyText(copy, 'groupStatus', 'Status'), items: [
        { id: 'model', label: copyText(copy, 'model', 'Model'), kind: 'model', available: capabilities?.hasModel === true || capabilities?.hasModelPicker === true, reason: unavailable },
        { id: 'reasoning', label: copyText(copy, 'reasoning', 'Reasoning'), kind: 'reasoning', available: capabilities?.hasReasoning === true || capabilities?.hasReasoningPicker === true, reason: unavailable },
        { id: 'status', label: copyText(copy, 'status', 'Status'), kind: 'status', available: capabilities?.hasStatus === true, reason: unavailable },
      ] },
      { id: 'session', label: copyText(copy, 'groupSession', 'Session'), items: ['newSession', 'forkSession', 'archiveSession'].map((id) => ({
        id, label: copyText(copy, id, id), kind: id, available: capabilities?.sessionActions?.[id] === true, reason: unavailable,
      })) },
    ];
  }

  function filterAddItems(groups, query) {
    const needle = typeof query === 'string' ? query.trim().toLowerCase() : '';
    const items = (Array.isArray(groups) ? groups : []).flatMap(group => (Array.isArray(group?.items) ? group.items : []).map(item => ({ ...item, group: group.id, groupLabel: group.label })));
    return needle === '' ? items : items.filter(item => [item.id, item.label, item.description, item.detail, item.group, item.groupLabel].some(value => typeof value === 'string' && value.toLowerCase().includes(needle)));
  }

  function catalogModels(catalog) {
    return (Array.isArray(catalog?.providers) ? catalog.providers : []).flatMap(provider =>
      typeof provider?.id === 'string' && Array.isArray(provider.models) ? provider.models.filter(model => typeof model?.id === 'string').map(model => ({ provider, model })) : []);
  }

  function modelOptions(catalog, current) {
    return catalogModels(catalog).map(({ provider, model }) => ({
      id: provider.id + '/' + model.id,
      label: [provider.label, model.label].filter(value => typeof value === 'string' && value !== '').join(' · ') || model.id,
      detail: provider.id + '/' + model.id,
      active: current?.provider === provider.id && current?.model === model.id,
    }));
  }

  function reasoningOptions(catalog, current) {
    const match = catalogModels(catalog).find(({ provider, model }) => provider.id === current?.provider && model.id === current?.model);
    return (Array.isArray(match?.model?.reasoningEfforts) ? match.model.reasoningEfforts : []).filter(value => typeof value === 'string').map(value => ({
      id: value, label: value, detail: match.model.id, active: current?.reasoningEffort === value,
    }));
  }

  function statusLines(copy, state) {
    const blank = copyText(copy, 'noValue', '—');
    const value = key => typeof state?.[key] === 'string' && state[key] !== '' ? state[key] : blank;
    return [
      { key: copyText(copy, 'session', 'Session'), value: value('sessionId') },
      { key: copyText(copy, 'workspace', 'Workspace'), value: value('workspace') },
      { key: copyText(copy, 'model', 'Model'), value: value('modelLabel') },
      { key: copyText(copy, 'reasoning', 'Reasoning'), value: value('reasoningEffort') },
      { key: copyText(copy, 'context', 'Context'), value: Number.isFinite(state?.contextPercent) ? Math.round(state.contextPercent) + '%' : blank },
    ];
  }

  function commandContributions(options) {
    const copy = options?.copy ?? {};
    if (options?.adapter) {
      const available = session => options.adapter.available(session.sessionId);
      const popup = (name, key, getOptions, select) => ({ name,
        label: () => copyText(copy, key, key), description: () => copyText(copy, key, key), available,
        ui: { kind: 'popupSelect', options: (session, signal) => getOptions(session.sessionId, signal),
          onSelect: async (option, session) => { await select(session.sessionId, option); } } });
      return [
        ...options.openAddMenu ? [{ name:'composer-add-context', label:()=>copyText(copy,'add','Add'), description:()=>copyText(copy,'add','Add'),
          available: options.hasComposer, ui:{kind:'action',run:options.openAddMenu} }] : [],
        popup('composer-model','model',options.adapter.modelOptions,options.adapter.selectModel),
        popup('composer-reasoning','reasoning',options.adapter.reasoningOptions,options.adapter.selectReasoning),
        ...options.openStatus ? [{name:'composer-status',label:()=>copyText(copy,'status','Status'),description:()=>copyText(copy,'status','Status'),
          available:options.hasComposer,ui:{kind:'action',run:options.openStatus}}] : [],
      ];
    }
    const action = (name, key, run) => ({ name, label: () => copyText(copy, key, key), description: () => copyText(copy, key, key), available: () => typeof run === 'function', ui: { kind: 'action', run } });
    const popup = (name, key, list) => ({ name, label: () => copyText(copy, key, key), description: () => copyText(copy, key, key), available: () => typeof options?.openModelPicker === 'function',
      ui: { kind: 'popupSelect', options: async () => list(), onSelect: async (option, session) => options.openModelPicker?.(session, key, option) } });
    const rows = [
      action('composer-add-context', 'add', options?.openAddMenu),
      popup('composer-model', 'model', () => modelOptions(options?.catalog, options?.current)),
      popup('composer-reasoning', 'reasoning', () => reasoningOptions(options?.catalog, options?.current)),
      action('composer-status', 'status', options?.openStatus ?? options?.openAddMenu),
    ];
    for (const [key, panel] of [['skills', 'skills'], ['plugins', 'plugins'], ['goals', 'goals'], ['schedules', 'schedules']]) {
      if (options?.panels?.[panel] === true) rows.push(action('composer-' + key, key, session => options.openPanel?.(panel, session)));
    }
    return rows;
  }

  function menuKey(state, event) {
    if (event?.isComposing || event?.keyCode === 229 || event?.nativeMenu || event?.ctrlKey || event?.metaKey || event?.altKey) return 'ignored';
    if (event?.key === 'Escape') { state?.close?.(); return 'closed'; }
    if (event?.key === 'ArrowUp' || event?.key === 'ArrowDown') return 'moved';
    if (event?.key === 'Enter') {
      const item = state?.items?.[state.index ?? 0];
      if (item?.available !== true || typeof state?.run !== 'function') return 'ignored';
      state.run(item);
      return 'ran';
    }
    return 'ignored';
  }
  // #endregion composer-commands

  if (typeof window === 'undefined' || window.__ModuleLoader__ === undefined) return;

  window.__ModuleLoader__.load({
    id: 'dsh-input-recall',
    factory(require) {
      const React = require('react');
      const h = React.createElement;

      const TIPS_KEY = 'dsh-input-recall:v1:tips-off';
      const SLOT_LEFT = 'conversation.input.left';
      const SLOT_DOCK = 'conversation.composer.dock';

      const ZH = {
        context: '添加上下文',
        contextHint: '打开原生文件和会话引用',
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
        contextHint: 'Open the native file and conversation picker',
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
        '.dsh-input-recall-dock{display:flex;align-items:center;gap:8px;min-width:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,rgba(120,120,120,.95));}',
        '.dsh-input-recall-dock:empty{display:none;}',
        '.dsh-input-recall-ctx{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,inherit);cursor:pointer;}',
        '.dsh-input-recall-ctx:hover{background:color-mix(in srgb,var(--dsw-alias-label-secondary,#888) 14%,transparent);color:var(--dsw-alias-label-primary,inherit);}',
        '.dsh-input-recall-ctx:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#0f766e);outline-offset:1px;}',
        '.dsh-input-recall-ctx:disabled{opacity:.45;cursor:default;}',
        '.dsh-input-recall-add{display:inline-flex !important;flex-direction:row !important;flex-wrap:nowrap !important;align-items:center !important;justify-content:center !important;gap:3px !important;width:auto !important;height:24px !important;min-height:0 !important;padding:0 4px !important;border:0 !important;border-radius:7px;background:transparent !important;color:var(--dsw-alias-label-secondary,inherit) !important;font:inherit;font-size:11px;font-weight:500;line-height:1 !important;cursor:pointer;white-space:nowrap !important;transition:background .15s ease,color .15s ease;}',
        '.dsh-input-recall-add>svg{display:block;flex:none;}',
        '.dsh-input-recall-add>span{display:inline-block;line-height:1;}',
        '.dsh-input-recall-add:hover{background:color-mix(in srgb,var(--dsw-alias-label-secondary,#888) 10%,transparent) !important;color:var(--dsw-alias-label-primary,inherit) !important;}',
        '.dsh-input-recall-add[aria-expanded="true"]{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#0f766e) 12%,transparent) !important;color:var(--dsw-alias-label-primary,inherit) !important;}',
        '.dsh-input-recall-add:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#0f766e);outline-offset:1px;}',
        '.dsh-input-recall-add svg{width:12px;height:12px;flex:none;}',
        '.dsh-input-recall-add .dsh-input-recall-chev{width:10px;height:10px;opacity:.5;}',
        '.dsh-input-recall-menu{position:absolute;bottom:calc(100% + 8px);left:0;z-index:20;width:min(296px,78vw);max-height:min(440px,50vh);overflow:auto;padding:8px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.3));border-radius:12px;background:var(--dsw-alias-bg-l1,Canvas);color:var(--dsw-alias-label-primary,CanvasText);box-shadow:0 16px 40px rgba(0,0,0,.18),0 2px 8px rgba(0,0,0,.08);}',
        '.dsh-input-recall-menu input{width:100%;box-sizing:border-box;height:30px;margin:0 0 6px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.3));border-radius:7px;background:transparent;color:inherit;font:inherit;font-size:12px;outline:none;}',
        '.dsh-input-recall-menu input:focus{border-color:var(--dsw-alias-brand-primary,#0f766e);}',
        '.dsh-input-recall-group{padding:6px 6px 2px;font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,rgba(120,120,120,.9));}',
        '.dsh-input-recall-option{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:6px 8px;border:0;border-radius:7px;background:transparent;color:inherit;font:inherit;font-size:12px;line-height:1.35;text-align:left;cursor:pointer;}',
        '.dsh-input-recall-option:hover,.dsh-input-recall-option[aria-selected="true"]{background:color-mix(in srgb,var(--dsw-alias-label-secondary,#888) 9%,transparent);}',
        '.dsh-input-recall-option:disabled{opacity:.45;cursor:default;}',
        '.dsh-input-recall-dot{width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.3;flex:none;}',
        '.dsh-input-recall-picon{width:16px;height:16px;border-radius:4px;background:color-mix(in srgb,var(--dsw-alias-label-secondary,#888) 12%,transparent);color:var(--dsw-alias-label-secondary,inherit);display:inline-flex;align-items:center;justify-content:center;font-size:9px;font-weight:600;flex:none;line-height:1;}',
        '.dsh-input-recall-option[aria-selected="true"] .dsh-input-recall-dot{opacity:1;background:var(--dsw-alias-brand-primary,#0f766e);}',
        '.dsh-input-recall-reason{margin-left:auto;font-size:10px;opacity:.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:42%;}',
        '.dsh-input-recall-desc{flex:1 1 0;min-width:0;margin-left:6px;font-size:10px;line-height:1.2;opacity:.5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        '.dsh-input-recall-name{flex:0 0 auto;max-width:48%;min-width:48px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        '.dsh-input-recall-back{align-self:flex-start;margin:2px 0 4px;padding:3px 6px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,inherit);font:inherit;font-size:11px;cursor:pointer;}',
        '.dsh-input-recall-back:hover{background:color-mix(in srgb,var(--dsw-alias-label-secondary,#888) 9%,transparent);}',
        '.dsh-input-recall-status{margin:4px 2px;font-size:12px;}',
        '.dsh-input-recall-status-row{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;}',
        '.dsh-input-recall-status dt{color:var(--dsw-alias-label-secondary,inherit);}',
        '.dsh-input-recall-status dd{margin:0;min-width:0;overflow-wrap:anywhere;}',
        '.dsh-input-recall-muted{margin:4px 2px;font-size:11px;color:var(--dsw-alias-label-secondary,inherit);}',
        '.dsh-input-recall-error{margin:4px 2px;font-size:11px;color:var(--dsw-alias-state-error-primary,#c2410c);}',
        '.dsh-input-recall-row{display:flex;align-items:center;gap:6px;min-width:0;max-width:100%;}',
        '.dsh-input-recall-preview{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:pre;color:var(--dsw-alias-label-primary,inherit);max-width:42vw;}',
        '.dsh-input-recall-kbd{font:inherit;font-size:11px;padding:0 4px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.3));border-radius:4px;color:var(--dsw-alias-label-secondary,inherit);}',
        '.dsh-input-recall-sep{opacity:.55;}',
        '.dsh-input-recall-close{padding:0 4px;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;cursor:pointer;}',
        '.dsh-input-recall-close:hover{background:color-mix(in srgb,var(--dsw-alias-label-secondary,#888) 14%,transparent);}',
      ].join('\n');

      function installStyles() {
        if (typeof document === 'undefined') return;
        const existing = document.querySelector('style[data-dsh-input-recall]');
        if (existing !== null) { existing.textContent = CSS; return; }
        const style = document.createElement('style');
        style.dataset.dshInputRecall = '';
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
        return after.toString() === '';
      }

      /** Is the caret on the editor's first rendered line? */
      function caretOnFirstLine(editor) {
        const selection = window.getSelection();
        if (editor === null || selection === null || selection.rangeCount === 0 || !selection.isCollapsed) return false;
        if (!editor.contains(selection.getRangeAt(0).startContainer)) return false;
        const range = selection.getRangeAt(0).cloneRange();
        range.collapse(true);
        const rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return true;
        const root = editor.getBoundingClientRect();
        const lineHeight = Number.parseFloat(window.getComputedStyle(editor).lineHeight);
        const step = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 20;
        return rect.top - root.top < step * 0.75;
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

      function AddMenuButton(props) {
        const { menu, t, sessionId } = props;
        const { draft = '', phase } = props.useInput?.(state => state) ?? {};
        const canReference = referenceReady(props, phase);
        const [open, setOpen] = React.useState(false);
        const [query, setQuery] = React.useState('');
        const [rows, setRows] = React.useState(null);
        const [error, setError] = React.useState('');
        const [busy, setBusy] = React.useState(false);
        const [statusData, setStatusData] = React.useState(null);
        const [skills, setSkills] = React.useState(null);
        const [plugins, setPlugins] = React.useState(null);
        const [previewSkills, setPreviewSkills] = React.useState([]);
        const [previewPlugins, setPreviewPlugins] = React.useState([]);
        const [catalogState, setCatalogState] = React.useState({});
        const [catalogRetry, setCatalogRetry] = React.useState(0);
        const [index, setIndex] = React.useState(0);
        const operation = React.useRef(0);
        const root = React.useRef(null);
        const insertion = React.useRef(null);
        const rememberInsertion = () => {
          insertion.current = null;
          if (!canReference) return;
          try {
            insertion.current = { ...props.inputActions.captureInsertion(), sessionId };
          } catch (error) {
            insertion.current = false;
            console.warn('[dsh-input-recall] cannot capture editor selection:', error);
          }
        };
        const rememberRef = React.useRef(rememberInsertion);
        rememberRef.current = rememberInsertion;
        const loadStatusRef = React.useRef(null);
        React.useEffect(() => {
          ++operation.current;
          insertion.current = null;
          setOpen(false); setPreviewSkills([]); setPreviewPlugins([]); setCatalogState({});
          setSkills(null); setPlugins(null); setRows(null); setStatusData(null); setError(''); setBusy(false);
          const unsubscribe = menu?.subscribe(kind => { ++operation.current; rememberRef.current(); setQuery(''); setRows(null); setSkills(null); setPlugins(null); setError(''); setBusy(false); setIndex(0); setStatus(kind === 'status'); setOpen(true); if(kind === 'status') void loadStatusRef.current?.(); });
          return () => { ++operation.current; unsubscribe?.(); };
        }, [sessionId]);
        const resetMenu = () => {
          ++operation.current;
          setBusy(false); setOpen(false); setRows(null); setStatus(false);
          setSkills(null); setPlugins(null); setError(''); setIndex(0); setQuery('');
        };
        React.useEffect(() => {
          if (!open) return;
          const dismiss = event => { if (!root.current?.contains(event.target)) resetMenu(); };
          document.addEventListener('pointerdown', dismiss, true);
          return () => document.removeEventListener('pointerdown', dismiss, true);
        }, [open]);
        React.useEffect(() => {
          if (!open) return;
          const controller = new AbortController();
          const load = async (url, key, set) => {
            set([]);
            setCatalogState(state => ({ ...state, [key]: { loading: true } }));
            try {
              const response = await fetch(url, { credentials: 'same-origin', signal: controller.signal });
              const data = await response.json();
              if (!response.ok) throw new Error(data?.error || ('HTTP ' + response.status));
              if (!Array.isArray(data?.[key])) throw new Error('Invalid ' + key + ' catalog');
              if (!controller.signal.aborted) {
                set(data[key]);
                setCatalogState(state => ({ ...state, [key]: { loading: false, empty: data[key].length === 0 } }));
              }
            } catch (err) {
              if (!controller.signal.aborted) setCatalogState(state => ({ ...state, [key]: { loading: false, error: err?.message || String(err) } }));
            }
          };
          void load('/dsh-input-recall/plugins?sessionId=' + encodeURIComponent(sessionId), 'plugins', setPreviewPlugins);
          if (sessionId) void load('/dsh-input-recall/skills?sessionId=' + encodeURIComponent(sessionId), 'skills', setPreviewSkills);
          return () => controller.abort();
        }, [open, sessionId, catalogRetry]);
        const zh = t === ZH;
        const copy = zh ? {groupContext:'上下文',groupCapability:'能力',groupStatus:'状态',groupSession:'会话',reference:'引用文件或会话',upload:'上传附件',uploadHint:'请使用宿主附件入口',skills:'技能',plugins:'插件',goals:'目标',plans:'计划模式',schedules:'定时任务',model:'模型',reasoning:'推理',status:'状态',newSession:'新会话',forkSession:'派生会话',archiveSession:'归档会话',unavailable:'请使用宿主对应入口'} : {};
        const modelAvailable = props.adapter?.available(sessionId) === true && phase === 'plain';
        const sessionActions = props.adapters?.navigation?.capabilities(sessionId) ?? {};
        const panels = props.adapters?.panel?.capabilities() ?? {};
        const groups = addGroups(copy, {hasStatus: Boolean(sessionId), hasSessions: canReference, hasModel: modelAvailable, hasReasoning: modelAvailable, hasSkills: Boolean(sessionId) && typeof fetch === 'function', hasPlugins: typeof fetch === 'function', panels, sessionActions});
        // Keep true capabilities explicit; addGroups never guesses host panel IDs.
        for (const group of groups) for (const item of group.items) {
          if (item.id === 'reference') item.available = canReference;
          if (item.id === 'model' || item.id === 'reasoning') item.available = modelAvailable;
        }
        const selectionReady = canReference && props.selection?.available === true;
        const pluginRow = plugin => ({ ...plugin, kind: 'plugin',
          available: selectionReady && callablePlugin(plugin), detail: plugin.description || '',
          reason: plugin.status === 'unmapped' ? (zh ? '尚未适配调用' : 'Calling not adapted yet') : (zh ? '当前会话不可调用' : 'Unavailable in this session'),
        });
        const previewGroups = [];
        if (previewPlugins.length > 0) {
          previewGroups.push({
            id: 'pluginsInstalled', label: zh ? '已安装插件' : 'Installed plugins',
            items: (query.trim() ? previewPlugins : previewPlugins.slice(0, 4)).map(pluginRow).concat([{ id: 'allPlugins', label: zh ? '查看全部插件' : 'All plugins', kind: 'drill', drill: 'plugins', available: true }]),
          });
        }
        if (previewSkills.length > 0) {
          previewGroups.push({
            id: 'skillsPreview', label: zh ? '技能' : 'Skills',
            items: (query.trim() ? previewSkills : previewSkills.slice(0, 4)).map(skill => ({
              id: 'skill:' + skill.name, label: skill.name, detail: skill.description || skill.whenToUse || '',
              description: skill.description || skill.whenToUse || '', kind: 'skill', available: selectionReady,
            })).concat([{ id: 'allSkills', label: zh ? '查看全部技能' : 'All skills', kind: 'drill', drill: 'skills', available: true }]),
          });
        }
        if (previewGroups.length > 0) {
          for (const group of groups) {
            group.items = group.items.filter(item => !((item.id === 'plugins' && previewPlugins.length > 0) || (item.id === 'skills' && previewSkills.length > 0)));
          }
          const at = groups.findIndex(group => group.id === 'capability');
          groups.splice(at < 0 ? groups.length : at, 0, ...previewGroups);
        }
        async function request(work, settle) {
          const token = ++operation.current; setError(''); setBusy(true);
          try { const value = await work(); if(token === operation.current) settle(value); }
          catch (err) { if(token === operation.current) setError(err?.message || String(err)); }
          finally { if(token === operation.current) setBusy(false); }
        }
        async function loadStatus() {
          await request(() => props.adapter.readStatus(sessionId), value => setStatusData(value));
        }
        loadStatusRef.current = loadStatus;
        const pickItem = (item, anchor) => {
          if (busy || item.available !== true) return;
          if (item.kind === 'plugin' || item.kind === 'skill') {
            try {
              const current = props.inputActions.captureInsertion();
              const span = insertion.current;
              if (!selectionReady || !span || span.sessionId !== sessionId || span.draftRev !== current.draftRev) throw new Error(zh ? '草稿已变化，请回到输入框重新打开菜单' : 'Draft changed; return to the composer and reopen the menu');
              props.selection.insert(item, sessionId, span);
              setOpen(false);
            } catch (err) { setError(err?.message || String(err)); }
            return;
          }
          if (item.id === 'reference') {
            if(openReference(props, draft, anchor, insertion.current)) setOpen(false);
            else setError(zh?'无法打开引用，请回到输入框重试':'Cannot open references; return to the composer and retry');
            return;
          }
          if (item.id === 'status') { setStatus(true); void loadStatus(); return; }
          if (item.id === 'model' || item.id === 'reasoning') {
            const kind = item.id;
            void request(() => kind === 'model' ? props.adapter.modelOptions(sessionId) : props.adapter.reasoningOptions(sessionId), options => {
              setRows({kind,options}); setQuery(''); setIndex(0);
            });
            return;
          }
          if (item.id === 'skills') {
            void request(async () => {
              const response = await fetch('/dsh-input-recall/skills?sessionId=' + encodeURIComponent(sessionId), { credentials: 'same-origin' });
              const data = await response.json().catch(() => null);
              if (!response.ok) throw new Error(data?.error || ('HTTP ' + response.status));
              if (!Array.isArray(data?.skills)) throw new Error('Invalid skills catalog');
              return data.skills;
            }, list => { setSkills(list); setQuery(''); setIndex(0); });
            return;
          }
          if (item.id === 'plugins') {
            void request(async () => {
              const response = await fetch('/dsh-input-recall/plugins?sessionId=' + encodeURIComponent(sessionId), { credentials: 'same-origin' });
              const data = await response.json().catch(() => null);
              if (!response.ok) throw new Error(data?.error || ('HTTP ' + response.status));
              if (!Array.isArray(data?.plugins)) throw new Error('Invalid plugins catalog');
              return data.plugins;
            }, list => { setPlugins(list); setQuery(''); setIndex(0); });
            return;
          }
          if (item.kind === 'drill') {
            const target = item.drill;
            void request(async () => {
              const url = target === 'skills'
                ? '/dsh-input-recall/skills?sessionId=' + encodeURIComponent(sessionId)
                : '/dsh-input-recall/plugins?sessionId=' + encodeURIComponent(sessionId);
              const response = await fetch(url, { credentials: 'same-origin' });
              const data = await response.json().catch(() => null);
              if (!response.ok) throw new Error(data?.error || ('HTTP ' + response.status));
              if (!Array.isArray(data?.[target])) throw new Error('Invalid ' + target + ' catalog');
              return data[target];
            }, list => {
              if (target === 'skills') setSkills(list); else setPlugins(list);
              setQuery(''); setIndex(0);
            });
            return;
          }
          if (item.option) { void request(() => rows.kind === 'model' ? props.adapter.selectModel(sessionId,item.option) : props.adapter.selectReasoning(sessionId,item.option), () => setOpen(false)); return; }
          if (item.kind === 'panel') { void request(() => props.adapters?.panel?.run(item.panel), () => setOpen(false)); return; }
          if (['newSession', 'forkSession', 'archiveSession'].includes(item.id)) {
            if (item.id === 'archiveSession' && !window.confirm(zh ? '归档当前会话？' : 'Archive this session?')) return;
            void request(() => props.adapters?.navigation?.run(item.id, sessionId), () => setOpen(false));
          }
        };
        const skillItems = Array.isArray(skills) ? skills.map(skill => ({
          id: 'skill:' + skill.name, label: skill.name, detail: skill.description || skill.whenToUse || '',
          kind: 'skill', available: selectionReady, group: 'skills', groupLabel: zh ? '技能' : 'Skills',
        })) : null;
        const pluginItems = Array.isArray(plugins) ? plugins.map(plugin => ({
          ...pluginRow(plugin), group: 'plugins', groupLabel: zh ? '已安装插件' : 'Installed plugins',
        })) : null;
        const base = skillItems ?? pluginItems ?? filterAddItems(groups, query);
        const needle = query.trim().toLowerCase();
        const visible = rows ? rows.options.filter(row => (row.label+' '+(row.group?.label||'')).toLowerCase().includes(needle)).map(option=>({id:option.id,label:option.label,available:true,option}))
          : (needle === '' ? base : base.filter(item => (item.id+' '+item.label+' '+(item.detail||'')+' '+(item.groupLabel||'')).toLowerCase().includes(needle)));
        const selectedIndex = busy ? -1 : visible[index]?.available === true ? index : visible.findIndex(item => item.available === true);
        const selectionKey = visible.map(item => item.id + ':' + item.available).join('\n');
        React.useEffect(() => {
          if (index !== selectedIndex) setIndex(selectedIndex);
          if (open && selectedIndex >= 0) root.current?.querySelectorAll?.('[role="option"]')?.[selectedIndex]?.scrollIntoView?.({ block: 'nearest' });
        }, [open, selectedIndex, selectionKey]);
        const keyboard = event => {
          if(event.nativeEvent?.isComposing || event.isComposing || event.keyCode===229 || event.ctrlKey || event.altKey || event.metaKey) return;
          if(event.key==='Escape') { event.preventDefault();event.stopPropagation();resetMenu();root.current?.querySelector('button')?.focus(); }
          if(event.key==='ArrowDown' || event.key==='ArrowUp') {
            event.preventDefault(); event.stopPropagation();
            const enabled = visible.map((item, i) => item.available === true ? i : -1).filter(i => i >= 0);
            const at = enabled.indexOf(selectedIndex);
            if (enabled.length) setIndex(enabled[(at + (event.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length]);
          }
          if(event.key==='Enter') { event.preventDefault();event.stopPropagation();const item=visible[selectedIndex];if(item)pickItem(item,root.current?.querySelector('button')); }
        };
        const label = zh ? '添加' : 'Add';
        const search = zh ? '搜索添加项' : 'Search actions';
        const [status, setStatus] = React.useState(false);
        const grouped = [];
        for (let i = 0; i < visible.length; i += 1) {
          const item = visible[i];
          const groupLabel = rows ? (rows.kind === 'model' ? (zh ? '模型' : 'Models') : (zh ? '推理' : 'Reasoning')) : (item.groupLabel || '');
          const last = grouped[grouped.length - 1];
          if (last !== undefined && last.label === groupLabel) last.items.push({ item, index: i });
          else grouped.push({ label: groupLabel, items: [{ item, index: i }] });
        }
        const optionRow = ({ item, index: i }) => h('button', {
          key: item.id, type: 'button', role: 'option', 'aria-selected': selectedIndex === i,
          disabled: busy || !item.available, className: 'dsh-input-recall-option',
          onClick: event => pickItem(item, event.currentTarget),
        },
          item.kind === 'plugin'
            ? h('span', { className: 'dsh-input-recall-picon', 'aria-hidden': 'true' }, String(item.label || '?').slice(0, 1).toUpperCase())
            : h('span', { className: 'dsh-input-recall-dot' }),
          h('span', { className: 'dsh-input-recall-name' }, item.label),
          item.detail && h('span', { className: 'dsh-input-recall-desc', title: item.detail }, item.detail),
          item.option?.active && h('span', { className: 'dsh-input-recall-reason' }, zh ? '当前' : 'Current'),
          !item.available && item.reason && h('span', { className: 'dsh-input-recall-reason' }, item.reason));
        return h('span', { ref: root, style: { position: 'relative' } },
          h('button', {
            type: 'button', className: 'dsh-input-recall-add', 'aria-expanded': open, 'aria-haspopup': 'menu', title: label,
            onMouseDown: event => { if (event.button === 0 && !open) { event.preventDefault(); rememberInsertion(); } },
            onClick: event => { if (!open && event.detail === 0) rememberInsertion(); resetMenu(); setOpen(!open); },
          },
            h('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false' },
              h('path', { d: 'M8 3.2v9.6M3.2 8h9.6', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round' })),
            label,
            h('svg', { className: 'dsh-input-recall-chev', viewBox: '0 0 12 12', 'aria-hidden': 'true', focusable: 'false' },
              h('path', { d: 'M2.5 4.5 6 8l3.5-3.5', fill: 'none', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round', strokeLinejoin: 'round' }))),
          open && h('div', { role: 'dialog', 'aria-label': label, className: 'dsh-input-recall-menu', style: { maxHeight: 'min(440px, 50vh)', overflowY: 'auto' }, onKeyDown: keyboard },
            h('input', { autoFocus: true, 'aria-label': search, placeholder: search, value: query, onChange: e => { setQuery(e.target.value); setIndex(0); } }),
            busy && h('p', { role: 'status', className: 'dsh-input-recall-muted' }, zh ? '正在读取…' : 'Loading…'),
            error && h('p', { role: 'alert', className: 'dsh-input-recall-error' }, error),
            h('p', { className: 'dsh-input-recall-muted' }, zh ? '选择能力作为输入标签；发送时核实可调用工具。未适配项请使用独立管理入口。' : 'Select a capability tag; callable tools are checked again on send. Unadapted entries have separate management controls.'),
            (plugins ?? previewPlugins).filter(plugin => needle === '' || (plugin.id + ' ' + plugin.label).toLowerCase().includes(needle)).map(plugin => h('button', {
              key: 'manage:' + plugin.id, type: 'button', className: 'dsh-input-recall-back', disabled: busy || typeof props.adapters?.panel?.openBundle !== 'function',
              onClick: () => { void request(() => props.adapters.panel.openBundle(plugin.id), () => setOpen(false)); },
            }, (zh ? '管理 ' : 'Manage ') + plugin.label)),
            ['plugins', 'skills'].map(key => {
              const state = catalogState[key];
              if (!state) return null;
              const title = key === 'skills' ? (zh ? '技能' : 'skills') : (zh ? '插件' : 'plugins');
              if (state.loading) return h('p', { key, role: 'status', className: 'dsh-input-recall-muted' }, zh ? '正在读取' + title + '…' : 'Loading ' + title + '…');
              if (state.error) return h('div', { key, role: 'alert', className: 'dsh-input-recall-error' }, title + ': ' + state.error,
                h('button', { type: 'button', onClick: () => setCatalogRetry(value => value + 1) }, zh ? '重试' : 'Retry'));
              return state.empty ? h('p', { key, role: 'status', className: 'dsh-input-recall-muted' }, zh ? '没有可用' + title : 'No ' + title + ' available') : null;
            }),
            (rows || status || skillItems || pluginItems) && h('button', { type: 'button', className: 'dsh-input-recall-back', onClick: () => { ++operation.current; setBusy(false); setRows(null); setStatus(false); setSkills(null); setPlugins(null); setError(''); setIndex(0); setQuery(''); } }, '← ', zh ? '返回' : 'Back'),
            status ? h('dl', { className: 'dsh-input-recall-status' }, [...statusLines(zh ? { session: '会话', workspace: '工作区', model: '模型', reasoning: '推理', context: '上下文' } : {}, statusData ?? { sessionId }),
              { key: zh ? '当前目录' : 'Current directory', value: statusData?.cwd ?? '—' },
              { key: zh ? '权限' : 'Permission', value: statusData?.permission ?? '—' }].map(row => h('div', { key: row.key, className: 'dsh-input-recall-status-row' }, h('dt', null, row.key), h('dd', null, row.value)))) :
              h('div', { role: 'listbox', 'aria-label': rows ? (rows.kind === 'model' ? (zh ? '模型' : 'Models') : (zh ? '推理' : 'Reasoning')) : label },
                visible.length === 0 && h('p', { role: 'status', className: 'dsh-input-recall-muted' }, zh ? '没有可用选项' : 'No available options'),
                grouped.map(group => [
                  group.label !== '' && h('div', { key: 'group:' + group.label, className: 'dsh-input-recall-group', role: 'presentation' }, group.label),
                  ...group.items.map(optionRow),
                ]))));
      }

      function referenceReady(props, phase) {
        return phase === 'plain' && typeof props.sessionId === 'string' &&
          typeof props.inputActions?.captureInsertion === 'function' &&
          typeof props.sessions?.scope === 'function' && typeof props.inputTriggers?.sessionOf === 'function';
      }

      function openReference(props, draft, anchor, savedInsertion) {
        if (savedInsertion === false) return false;
        try {
          const scope = props.sessions.scope(props.sessionId);
          if (!scope) return false;
          const current = props.inputActions.captureInsertion();
          if (savedInsertion && savedInsertion.draftRev !== current.draftRev) return false;
          const { end, draftRev } = savedInsertion ?? current;
          const editor = editorOf(anchor.closest('[data-composer-card]'));
          if (editor && document.activeElement !== editor) editor.focus({ preventScroll: true });
          props.inputTriggers.sessionOf(scope).toggleSource('reference', {
            trigger: '@', query: '', quoted: false,
            position: draft.slice(0, end).trim() === '' ? 'leading' : 'inline',
            span: { start: end, end, draftRev },
          });
          return true;
        } catch (error) {
          console.warn('[dsh-input-recall] cannot open the reference picker:', error);
          return false;
        }
      }

      /** Tool-row control: hands the request to the native reference picker. */
      function ContextButton(props) {
        const t = props.t !== undefined ? props.t : EN;
        const { draft = '', phase } = props.useInput?.((state) => state) ?? {};
        const ready = referenceReady(props, phase);
        return h('button', {
          type: 'button',
          className: 'dsh-input-recall-ctx',
          title: t.contextHint,
          'aria-label': t.context,
          'aria-haspopup': 'listbox',
          disabled: !ready,
          onMouseDown: (event) => {
            // Preserve the editor's selection without activating on press.
            if (event.button === 0) event.preventDefault();
          },
          onClick: (event) => {
            if (!ready) return;
            openReference(props, draft, event.currentTarget);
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

        const pending = React.useRef({ frame: null, timer: null, generation: 0 });
        function cancelRecallWork() {
          const work = pending.current;
          work.generation += 1;
          if (work.frame !== null) window.cancelAnimationFrame?.(work.frame);
          if (work.timer !== null) window.clearTimeout?.(work.timer);
          work.frame = work.timer = null;
          mem.current.selfApplying = false;
        }
        React.useEffect(() => {
          mem.current.browse = null;
          cancelRecallWork();
          return cancelRecallWork;
        }, [props.sessionId, phase]);

        function applyDraft(text) {
          if (actions === undefined || actions === null) return;
          cancelRecallWork();
          const work = pending.current;
          const generation = work.generation;
          mem.current.selfApplying = true;
          try {
            actions.setDraft(text);
          } catch (error) {
            mem.current.selfApplying = false;
            console.warn('[dsh-input-recall] cannot restore a draft:', error);
            return;
          }
          mem.current.draft = text;
          if (mem.current.browse) mem.current.browse.expected = text;
          mem.current.dismissed = '';
          setDismissed('');
          work.frame = window.requestAnimationFrame(() => {
            if (work.generation !== generation) return;
            work.frame = null;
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
          work.timer = window.setTimeout(() => {
            if (work.generation !== generation) return;
            work.timer = null;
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
            console.warn('[dsh-input-recall] completion failed:', error);
            return false;
          }
        }

        function nativeMenuOpen(card) {
          // The session controller owns menu state regardless of portal placement.
          try {
            const scope = props.sessions?.scope?.(props.sessionId);
            const snapshot = scope && props.inputTriggers?.sessionOf?.(scope)?.menu?.getSnapshot?.();
            if (typeof snapshot?.open === 'boolean') return snapshot.open;
          } catch (error) {
            // Older/unmounted hosts fall back to visible DOM, never stale state.
          }
          if (card.querySelector('[role="listbox"]') !== null) return true;
          for (const menu of document.querySelectorAll?.('[role="listbox"], [role="menu"]') ?? []) {
            const owner = menu.closest?.('[data-session-id]');
            const sessionId = menu.getAttribute?.('data-session-id') ?? owner?.getAttribute?.('data-session-id');
            if (sessionId && sessionId !== props.sessionId) continue;
            if (menu.hidden || menu.closest?.('[hidden], [aria-hidden="true"]')) continue;
            const style = window.getComputedStyle(menu);
            if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') continue;
            if (menu.getClientRects?.().length > 0) return true;
          }
          return false;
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
          if (nativeMenuOpen(card)) return;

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
            // Keep selection and multi-line editor navigation owned by the host.
            if (key === 'ArrowUp' ? !caretOnFirstLine(editor) : !caretAtEnd(editor)) return;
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
          return h('div', { ref: rootRef, className: 'dsh-input-recall-dock', 'data-dsh-input-recall': '' });
        }

        const children = [];
        if (suggesting) {
          const suffix = pool[pick % pool.length];
          // A suffix can carry a leading space or a line break; show it as one
          // readable line while the title keeps the exact characters.
          const oneLine = suffix.replace(/\r?\n/g, ' ⏎ ');
          const preview = oneLine.length > 90 ? oneLine.slice(0, 90) + '…' : oneLine;
          children.push(
            h('div', { className: 'dsh-input-recall-row', key: 'suggest' },
              h('span', { className: 'dsh-input-recall-preview', title: suffix }, '→ ' + preview),
              h('span', { className: 'dsh-input-recall-sep' }, t.tick),
              h('kbd', { className: 'dsh-input-recall-kbd' }, t.keysTab),
              h('span', null, t.complete),
              h('span', { className: 'dsh-input-recall-sep' }, t.tick),
              h('kbd', { className: 'dsh-input-recall-kbd' }, t.keysAlt),
              h('span', null, t.cycle + ' ' + String((pick % pool.length) + 1) + '/' + String(pool.length)),
              h('span', { className: 'dsh-input-recall-sep' }, t.tick),
              h('kbd', { className: 'dsh-input-recall-kbd' }, t.keysEsc),
              h('span', null, t.dismiss),
            ),
          );
        } else if (tips) {
          children.push(
            h('div', { className: 'dsh-input-recall-row', key: 'tips' },
              h('span', null, t.tipHistory),
              h('span', { className: 'dsh-input-recall-sep' }, t.tick),
              h('span', null, t.tipContext),
              h('span', { className: 'dsh-input-recall-sep' }, t.tick),
              h('span', null, t.tipCommand),
              h('button', {
                type: 'button',
                className: 'dsh-input-recall-close',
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

        return h('div', { ref: rootRef, className: 'dsh-input-recall-dock', 'data-dsh-input-recall': '' }, children);
      }

      return {
        inject: ['slots', 'sessions', 'inputTriggers', 'conversation'],
        apply(ctx) {
          installStyles();
          const t = copyOf(ctx);
          const sessions = ctx.get('sessions');
          const inputTriggers = ctx.get('inputTriggers');
          const hostServices = { sessions };
          const adapter = createHostAdapter(hostServices);
          const adaptersRef = { current: { host: adapter, navigation: null, panel: null } };
          for (const key of ['modelDirectories', 'workspaces']) {
            if (typeof ctx.inject === 'function') ctx.inject([key], scope => {
              hostServices[key] = scope[key] ?? scope.get?.(key);
              scope.effect?.(() => () => { delete hostServices[key]; });
            });
          }
          if (typeof ctx.inject === 'function') {
            ctx.inject(['uiWorkspace'], scope => {
              hostServices.uiWorkspace = scope.uiWorkspace ?? scope.get?.('uiWorkspace');
              adaptersRef.current.navigation = createNavigationAdapter(hostServices);
              scope.effect?.(() => () => {
                delete hostServices.uiWorkspace;
                adaptersRef.current.navigation = null;
              });
            });
            ctx.inject(['layout', 'pluginNavigation'], scope => {
              hostServices.layout = scope.layout ?? scope.get?.('layout');
              hostServices.pluginNavigation = scope.pluginNavigation ?? scope.get?.('pluginNavigation');
              adaptersRef.current.panel = createPanelAdapter({
                slots: ctx.slots,
                layout: hostServices.layout,
                pluginNavigation: hostServices.pluginNavigation,
              });
              scope.effect?.(() => () => {
                delete hostServices.layout;
                delete hostServices.pluginNavigation;
                adaptersRef.current.panel = null;
              });
            });
          }
          const disposers = [];
          const track = (value) => { if (typeof value === 'function') disposers.push(value); return value; };
          let disposed = false;
          const serializationControllers = new Set();
          const conversation = ctx.get('conversation');
          const selection = { available: typeof inputTriggers?.registerSource === 'function' && typeof conversation?.input?.for === 'function',
            insert(item, sessionId, span) {
              if (disposed || !this.available) throw new Error('Capability selection unavailable');
              const data = selectionData(item, sessionId);
              const ref = JSON.stringify(data);
              const actx = sessions.scope(sessionId);
              if (!actx || typeof actx.bail !== 'function' || actx.bail(actx, 'slash/input-insert-reference', {
                reference: { source: SELECTION_SOURCE, ref, label: data.label, clipboardText: selectionClipboard(ref) },
                span: { start: span.start, end: span.end, draftRev: span.draftRev },
              }) !== true) throw new Error('Could not insert capability selection');
              // A focus failure must not reinterpret an already committed edit as a failed insertion.
              try { conversation.input.for(actx).focus(); } catch (error) { console.warn('[dsh-input-recall] cannot focus composer:', error); }
            },
          };
          if (selection.available) track(inputTriggers.registerSource({
            trigger: '/', name: SELECTION_SOURCE, candidates: async () => [], onPick: () => undefined,
            codec: { clipboardText: selectionClipboard, async serialize(ref, signal) {
              const data = parseSelection(ref);
              if (disposed || signal?.aborted) throw new Error('Capability serialization aborted');
              const ownerScope = sessions.scope(data.sessionId);
              // The codec has no caller-session parameter. Admit only a live owner send
              // that still contains this chip; workspace migration clears the old owner.
              // This bounds the normal migration path, not arbitrary concurrent copies.
              const ownerInput = ownerScope ? conversation.input.for(ownerScope) : undefined;
              const check = () => {
                if (disposed || signal?.aborted) throw new Error('Capability serialization aborted');
                const state = ownerInput?.state?.getSnapshot();
                if (!ownerScope || sessions.scope(data.sessionId) !== ownerScope || !ownerInput || conversation.input.for(ownerScope) !== ownerInput || state?.phase !== 'sending' || !Array.isArray(state.occurrences) || !state.occurrences.some(occurrence => occurrence.source === SELECTION_SOURCE && occurrence.ref === ref)) {
                  throw new Error('Capability owner changed; remove the tag and select it again in this conversation');
                }
              };
              // Host executes default-sink before publishing its new public sending
              // state (facade.run). Resume after that synchronous publication.
              await Promise.resolve();
              check();
              const controller = new AbortController();
              const abort = () => controller.abort();
              signal?.addEventListener('abort', abort, { once: true });
              serializationControllers.add(controller);
              try {
                const key = data.kind === 'skill' ? 'skills' : 'plugins';
                const response = await fetch('/dsh-input-recall/' + key + '?sessionId=' + encodeURIComponent(data.sessionId), { credentials: 'same-origin', signal: controller.signal });
                check();
                const catalog = await response.json();
                check();
                if (!response.ok || !Array.isArray(catalog?.[key])) throw new Error(catalog?.error || 'Capability catalog unavailable');
                if (data.kind === 'skill') {
                  if (!catalog.skills.some(skill => skill.name === data.id)) throw new Error('Selected skill unavailable');
                  return ' 使用 /' + data.id + ' ';
                }
                const current = catalog.plugins.find(plugin => plugin.id === data.id);
                if (!callablePlugin(current) || data.tools.some(tool => !exactTools(current).some(live => live.name === tool.name && live.description === tool.description))) throw new Error('Selected plugin tools unavailable');
                return '\n使用所选插件 ' + data.label + ' 的以下精确工具完成当前任务（仅在任务需要时调用，不要仅复述包名；仍遵守工具参数、权限和确认要求）：\n' + data.tools.map(tool => '- ' + tool.name + ': ' + tool.description).join('\n') + '\n';
              } finally {
                signal?.removeEventListener('abort', abort);
                serializationControllers.delete(controller);
              }
            } },
          }));


          try {
            track(ctx.slots.inject(SLOT_LEFT, () => ctx.slots.register(
              { name: SLOT_LEFT, id: 'dsh-input-recall:context', order: 20 },
              (props) => h(ContextButton, { ...props, t, sessions, inputTriggers }),
            )));
          } catch (error) {
            console.error('[dsh-input-recall] tool-row control failed to register:', error);
          }

          try {
            // `sessionId` is part of this slot's standard props (verified live
            // through the client Slot inspector), so no registration-level
            // inject is needed; `t` rides in through the render closure.
            track(ctx.slots.inject(SLOT_DOCK, () => ctx.slots.register(
              { name: SLOT_DOCK, id: 'dsh-input-recall:assist', order: 10 },
              (props) => h(ComposerAssist, Object.assign({}, props, { t, sessions, inputTriggers })),
            )));
          } catch (error) {
            console.error('[dsh-input-recall] composer assist failed to register:', error);
          }

          // Retain only mounted composer listeners, scoped to this plugin instance.
          const listeners = new Map();
          const menuFor = sessionId => ({ subscribe(fn) {
            if (!sessionId || disposed) return;
            const group = listeners.get(sessionId) ?? new Set();
            listeners.set(sessionId, group);
            group.add(fn);
            return () => { group.delete(fn); if (!group.size && listeners.get(sessionId) === group) listeners.delete(sessionId); };
          } });
          track(ctx.slots.inject(SLOT_LEFT, () => ctx.slots.register(
            { name: SLOT_LEFT, id: 'dsh-input-recall:add', order: 21 },
            props => h(AddMenuButton, { ...props, t, sessions, inputTriggers, selection, adapter, adapters: adaptersRef.current, menu: menuFor(props.sessionId) }),
          )));
          if (typeof ctx.inject === 'function') ctx.inject(['commandUi'], scope => {
            const commands = scope.commandUi ?? scope.get?.('commandUi');
            if (typeof commands?.register !== 'function') return;
            const notify = (session, kind) => { for (const fn of listeners.get(session?.sessionId) ?? []) fn(kind); };
            const rows = commandContributions({ adapter, copy: t === ZH ? {add:'添加上下文',model:'模型',reasoning:'推理',status:'状态'} : {},
              hasComposer: session => listeners.has(session?.sessionId),
              openAddMenu: session => notify(session, 'add'), openStatus: session => notify(session, 'status') });
            const registerRow = (target, row) => target.effect(() => {
              try { return commands.register(row); }
              catch (error) { console.warn('[dsh-input-recall] cannot register command:', row?.name, error); }
            });
            for (const row of rows) {
              // Missing optional directory means no fake model command contribution.
              if (row.ui.kind === 'popupSelect') {
                if (typeof ctx.inject === 'function') ctx.inject(['modelDirectories'], modelScope => registerRow(modelScope, row));
              } else registerRow(scope, row);
            }
          });

          const dispose = () => {
            if (disposed) return;
            disposed = true;
            for (const controller of serializationControllers) controller.abort();
            serializationControllers.clear();
            listeners.clear();
            for (const off of disposers.splice(0)) {
              try {
                off();
              } catch (error) {
                console.warn('[dsh-input-recall] dispose step failed:', error);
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
