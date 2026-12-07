/**
 * dsh-input-recall — host half.
 *
 * The client module owns the tool-row control, recall history and completion.
 * This host half only exposes the current session's skill catalog to that
 * control, so the Add menu can show real skills instead of a disabled row.
 *
 * The route is read-only: it returns names and descriptions, never skill
 * bodies, file paths or session content.
 */

import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

export const name = 'dsh-input-recall';

export const inject = ['webServer', 'sessionSkillCatalog', 'profileContext'];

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
      try {
        json(response, 200, { plugins: await installedPlugins(ctx.profileContext) });
      } catch {
        // Filesystem and JSON errors may contain private paths or raw contents.
        json(response, 503, { error: 'Current profile catalog unavailable' });
      }
    },
  }), 'dsh-input-recall: installed plugins route');
}
