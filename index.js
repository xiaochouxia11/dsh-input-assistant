/**
 * dsh-input-recall — host half.
 *
 * The client module owns the tool-row control, recall history and completion.
 * This host half exposes the current session's skill catalog and an explicit
 * package-to-tool capability directory, never executing or enabling a tool.
 *
 * The route is read-only: it returns names and descriptions, never skill
 * bodies, file paths or session content.
 */

import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

export const name = 'dsh-input-recall';

export const inject = ['webServer', 'sessionSkillCatalog', 'profileContext', 'tools', 'agents'];

// Explicit adapter, verified against dsh-ffmpeg/lib/tools.js. Tool registries
// expose no package ownership: never infer ownership from a name prefix.
const PLUGIN_TOOLS = new Map([
  ['dsh-ffmpeg', Object.freeze([
    'ffmpeg_health', 'ffmpeg_probe', 'ffmpeg_cut', 'ffmpeg_concat',
    'ffmpeg_encode', 'ffmpeg_subtitle', 'ffmpeg_extract', 'ffmpeg_gif',
    'ffmpeg_frames', 'ffmpeg_adjust',
  ])],
  // eac-design-world 0.6.1: src/tools.mjs + plugin/host.mjs name prefix.
  // Read-only comparison surface only; no carrier aliases or production jobs.
  ['eac-design-world', Object.freeze(['eac_status', 'eac_library_list', 'eac_library_read'])],
  // dsh-remotion/lib/index.js + media-workbench.js (engine='remotion').
  ['dsh-remotion', Object.freeze(['remotion_health', 'remotion_project', 'remotion_render'])],
  // dsh-image-gen/lib/index.js.
  ['dsh-image-gen', Object.freeze(['generate_image', 'generate_images', 'edit_image', 'decompose_image_layers', 'find_inspiration', 'canvas_state', 'view_canvas'])],
  // @copylee/dsh-office/lib/index.js.
  ['@copylee/dsh-office', Object.freeze(['office_open', 'office_status', 'office_read', 'office_edit', 'office_help', 'office_render', 'office_save', 'office_close'])],
  // dsh-config-manager/lib/core/model-tools.js.
  ['dsh-config-manager', Object.freeze(['config_backup', 'config_list_snapshots', 'config_restore', 'config_sync_push', 'config_sync_pull', 'config_sync_preview', 'config_sync_apply', 'config_import_plan', 'config_import_apply'])],
  // dsh-undo-savepoint/lib/index.js.
  ['dsh-undo-savepoint', Object.freeze(['undo_snapshot', 'undo_note', 'undo_list', 'undo_diff', 'undo_restore', 'undo_prune', 'undo_doctor', 'undo_message_list', 'undo_message', 'undo_compact', 'undo_export', 'undo_import', 'undo_recent', 'undo_safe_mode', 'undo_scan'])],
  // dsh-design-studio/lib/tools/{assets,preview,handoff,inspect}.js.
  ['dsh-design-studio', Object.freeze(['preview_page', 'read_design_changes', 'handoff_design', 'compare_design', 'check_design', 'look_design', 'extract_design_system', 'save_frame', 'find_photos', 'find_icons', 'use_icons', 'use_fonts', 'pick_style'])],
]);

function pluginCapability(plugin, tools, agent) {
  const names = PLUGIN_TOOLS.get(plugin.id);
  if (names === undefined) return { ...plugin, status: 'unmapped', callable: false, tools: [] };
  const available = [];
  for (const name of names) {
    // No step admission is fabricated here. Conditional tools conservatively
    // remain unavailable; only the actual loop may admit those for its step.
    const definition = tools.executable(name, agent);
    if (definition?.name !== name) continue;
    available.push({ name, description: typeof definition.description === 'string' ? definition.description : '' });
  }
  return { ...plugin, status: available.length > 0 ? 'callable' : 'unavailable', callable: available.length > 0, tools: available };
}

function json(response, status, body) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function trusted(request) {
  const host = typeof request.headers.host === 'string' ? request.headers.host : '';
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host)) return false;
  const site = request.headers['sec-fetch-site'];
  return site === undefined || site === 'same-origin';
}

async function readProfile(profileContext) {
  // The launcher owns this identity; shell environment overlays and this
  // module's location cannot identify the host's active profile reliably.
  const dir = profileContext?.dir;
  if (typeof dir !== 'string' || dir.trim() === '' || !isAbsolute(dir)) {
    throw new Error('Current profile unavailable');
  }
  const manifest = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
  if (!Array.isArray(manifest?.dsh?.profile?.bundles)) throw new Error('Current profile unavailable');
  return { dir, manifest };
}

export function friendlyName(id, pkg) {
  const raw = typeof pkg?.dsh?.title === 'string' && pkg.dsh.title !== '' ? pkg.dsh.title
    : typeof pkg?.displayName === 'string' && pkg.displayName !== '' ? pkg.displayName
      : String(id).split('/').pop() || String(id);
  const base = raw.replace(/^dsh[-_]/i, '');
  if (/[\u4e00-\u9fff]/.test(base)) return base;
  return base.split(/[-_\s]+/).filter(Boolean).map(part =>
    part.length <= 3 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)).join(' ') || raw;
}

async function installedPlugins(profileContext) {
  const profile = await readProfile(profileContext);
  const bundles = [...new Set(profile.manifest.dsh.profile.bundles)];
  const rows = await Promise.all(bundles.map(async id => {
    // Bundle IDs are package names, never arbitrary paths into the profile.
    if (typeof id !== 'string' || !/^(?:@[a-zA-Z0-9_-]+\/)?[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(id)
      || id.startsWith('@deepseek-ai/')) return null;
    try {
      const pkg = JSON.parse(await readFile(join(profile.dir, 'node_modules', ...id.split('/'), 'package.json'), 'utf8'));
      const label = friendlyName(id, pkg);
      const description = typeof pkg?.description === 'string' ? pkg.description : '';
      return { id, label, description: description.length > 180 ? description.slice(0, 177) + '…' : description };
    } catch {
      return null;
    }
  }));
  return rows.filter(Boolean).sort((a, b) => a.label.localeCompare(b.label));
}

export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-input-recall/skills',
    handler: async (request, response) => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { allow: 'GET, HEAD' });
        response.end();
        return;
      }
      if (!trusted(request)) {
        json(response, 403, { error: 'forbidden' });
        return;
      }
      let sessionId;
      let limit = 0;
      try {
        const url = new URL(request.url ?? '/', 'http://localhost');
        sessionId = url.searchParams.get('sessionId') ?? '';
        const raw = Number(url.searchParams.get('limit') ?? '0');
        limit = Number.isInteger(raw) && raw > 0 ? Math.min(raw, 50) : 0;
      } catch {
        sessionId = '';
      }
      if (sessionId === '') {
        json(response, 400, { error: 'sessionId is required' });
        return;
      }
      try {
        const result = await ctx.sessionSkillCatalog.list({ sessionId });
        const skills = (Array.isArray(result?.skills) ? result.skills : [])
          .filter(skill => typeof skill?.name === 'string' && skill.name !== '')
          .map(skill => ({
            name: skill.name,
            description: typeof skill.description === 'string' ? skill.description : '',
            whenToUse: typeof skill.whenToUse === 'string' ? skill.whenToUse : '',
            modelInvocable: skill.modelInvocable === true,
          }));
        json(response, 200, { skills: limit > 0 ? skills.slice(0, limit) : skills, total: skills.length });
      } catch (error) {
        json(response, 500, { error: error instanceof Error ? error.message : String(error) });
      }
    },
  }), 'dsh-input-recall: session skills route');

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/dsh-input-recall/plugins',
    handler: async (request, response) => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { allow: 'GET, HEAD' });
        response.end();
        return;
      }
      if (!trusted(request)) {
        json(response, 403, { error: 'forbidden' });
        return;
      }
      let sessionId;
      try {
        sessionId = new URL(request.url ?? '/', 'http://localhost').searchParams.get('sessionId') ?? '';
      } catch {
        sessionId = '';
      }
      if (sessionId.trim() === '' || sessionId.length > 256) {
        json(response, 400, { error: 'sessionId is required' });
        return;
      }
      try {
        const agent = ctx.agents.get(sessionId);
        if (!agent || agent.id !== sessionId) {
          json(response, 503, { error: 'Current session capabilities unavailable' });
          return;
        }
        const installed = await installedPlugins(ctx.profileContext);
        // File reads may outlive a Session generation: do not use stale scope.
        if (ctx.agents.get(sessionId) !== agent) {
          json(response, 503, { error: 'Current session capabilities unavailable' });
          return;
        }
        json(response, 200, { plugins: installed.map(plugin => pluginCapability(plugin, ctx.tools, agent)) });
      } catch {
        // Filesystem and JSON errors may contain private paths or raw contents.
        json(response, 503, { error: 'Current profile catalog unavailable' });
      }
    },
  }), 'dsh-input-recall: installed plugins route');
}
