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

import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'dsh-input-recall';

export const inject = ['webServer', 'sessionSkillCatalog'];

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

const here = dirname(fileURLToPath(import.meta.url));
const nodeModules = dirname(here);
const profileDir = dirname(nodeModules);

async function readProfile() {
  const candidates = [profileDir].filter(value => typeof value === 'string' && value !== '');
  for (const dir of candidates) {
    try {
      const manifest = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
      if (Array.isArray(manifest?.dsh?.profile?.bundles)) return { dir, manifest };
    } catch {
      // try the next candidate
    }
  }
  // Linked development profiles live beside DSH_HOME, not beside this file.
  let fallback = null;
  const normalize = value => String(value).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  try {
    const profiles = await readdir(join(profileDir, 'profiles'), { withFileTypes: true });
    for (const entry of profiles) {
      if (!entry.isDirectory()) continue;
      const dir = join(profileDir, 'profiles', entry.name);
      try {
        const manifest = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
        const bundles = manifest?.dsh?.profile?.bundles;
        if (!Array.isArray(bundles) || !bundles.includes(name)) continue;
        const dependency = manifest?.dependencies?.[name];
        if (typeof dependency === 'string' && dependency.startsWith('link:')
          && normalize(dependency.slice(5)) === normalize(here)) return { dir, manifest };
        fallback ??= { dir, manifest };
      } catch {
        // not a profile
      }
    }
  } catch {
    // no profiles directory
  }
  return fallback;
}

async function installedPlugins() {
  const profile = await readProfile();
  if (profile === null) return [];
  const bundles = profile.manifest.dsh.profile.bundles;
  const rows = await Promise.all(bundles.map(async id => {
    if (typeof id !== 'string' || id === '' || id.startsWith('@deepseek-ai/')) return null;
    try {
      const pkg = JSON.parse(await readFile(join(profile.dir, 'node_modules', ...id.split('/'), 'package.json'), 'utf8'));
      const label = typeof pkg?.dsh?.title === 'string' && pkg.dsh.title !== '' ? pkg.dsh.title
        : typeof pkg?.displayName === 'string' && pkg.displayName !== '' ? pkg.displayName
          : typeof pkg?.name === 'string' && pkg.name !== '' ? pkg.name : id;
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
      try {
        sessionId = new URL(request.url ?? '/', 'http://localhost').searchParams.get('sessionId') ?? '';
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
        json(response, 200, { skills });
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
        json(response, 200, { plugins: await installedPlugins() });
      } catch (error) {
        json(response, 500, { error: error instanceof Error ? error.message : String(error) });
      }
    },
  }), 'dsh-input-recall: installed plugins route');
}
