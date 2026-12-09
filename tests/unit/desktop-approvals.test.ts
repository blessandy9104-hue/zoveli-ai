import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mintSession, COOKIE_NAME } from '../../packages/auth/src/index';
import { ZoveliHost } from '../../packages/host/src/index';
import { zoveliSoul } from '../../packages/soul/src/index';
import {
  createRequestHandler,
  type DesktopRequestOptions,
} from '../../apps/desktop/src/server/routes';

const savedEnv = {
  token: process.env.ZOVELI_API_TOKEN,
  required: process.env.ZOVELI_AUTH_REQUIRED,
  secret: process.env.ZOVELI_AUTH_SECRET,
};

function restoreEnv(): void {
  for (const [key, value] of [
    ['ZOVELI_API_TOKEN', savedEnv.token],
    ['ZOVELI_AUTH_REQUIRED', savedEnv.required],
    ['ZOVELI_AUTH_SECRET', savedEnv.secret],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

async function start(host: ZoveliHost): Promise<{ url: string; close: () => Promise<void> }> {
  const options: DesktopRequestOptions = {
    host,
    chatCfg: null,
    requestedModel: '',
    mathReady: false,
    homePage: '<!doctype html><title>test</title>',
    baseSystem: '',
    lenisBundle: null,
    origin: 'http://127.0.0.1',
  };
  const server: Server = createServer(createRequestHandler(options));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function soulHost() {
  const host = new ZoveliHost({ eventLog: null });
  host.mount([zoveliSoul]);
  const request = (await host.runTool('soul_approval_request', {
    kind: 'destructive',
    summary: 'Delete the note titled Draft.',
    tool: 'memory_delete_note',
    args: { title: 'Draft' },
  })) as any;
  return { host, request };
}

describe('desktop approval API', () => {
  beforeEach(() => {
    delete process.env.ZOVELI_API_TOKEN;
    delete process.env.ZOVELI_AUTH_REQUIRED;
    process.env.ZOVELI_AUTH_SECRET = 'zoveli-test-session-secret-0123456789';
  });

  afterEach(restoreEnv);

  it('lists pending approvals as the local user and never caches them', async () => {
    const { host, request } = await soulHost();
    const app = await start(host);
    try {
      const res = await fetch(`${app.url}/api/approvals`);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const data = await res.json();
      expect(data).toMatchObject({
        ok: true,
        available: true,
        actor: 'local-user',
      });
      expect(data.pending).toHaveLength(1);
      expect(data.pending[0]).toMatchObject({
        id: request.id,
        kind: 'destructive',
        summary: 'Delete the note titled Draft.',
        requestedBy: request.requestedBy,
        status: 'pending',
      });
      expect(data.pending[0].scope).toBe(request.scope);
      expect(typeof data.pending[0].expiresAt).toBe('string');
    } finally {
      await app.close();
    }
  });

  it('records an explicit human decision and refuses a second decision', async () => {
    const { host, request } = await soulHost();
    const app = await start(host);
    try {
      const res = await fetch(`${app.url}/api/approvals/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: request.id, decision: 'approved' }),
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toMatchObject({
        ok: true,
        actor: 'local-user',
        approval: { id: request.id, status: 'approved' },
      });

      const soul = host.ctx.get('soul') as any;
      expect(soul.approvals.get(request.id)).toMatchObject({
        status: 'approved',
        decidedBy: 'local-user',
      });

      const again = await fetch(`${app.url}/api/approvals/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: request.id, decision: 'denied' }),
      });
      expect(again.status).toBe(409);
      expect((await again.json()).error).toMatch(/not pending/);
    } finally {
      await app.close();
    }
  });

  it('uses the signed-in session email as the human actor', async () => {
    const { host, request } = await soulHost();
    const app = await start(host);
    try {
      const token = mintSession('person@example.com');
      const res = await fetch(`${app.url}/api/approvals/decide`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${COOKIE_NAME}=${encodeURIComponent(token)}`,
        },
        body: JSON.stringify({ id: request.id, decision: 'denied' }),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        ok: true,
        actor: 'person@example.com',
        approval: { id: request.id, status: 'denied' },
      });
      const soul = host.ctx.get('soul') as any;
      expect(soul.approvals.get(request.id).decidedBy).toBe('person@example.com');
    } finally {
      await app.close();
    }
  });

  it('requires the configured bearer token on both approval endpoints', async () => {
    process.env.ZOVELI_API_TOKEN = 'zoveli-test-api-token-0123456789';
    const { host, request } = await soulHost();
    const app = await start(host);
    try {
      expect((await fetch(`${app.url}/api/approvals`)).status).toBe(401);
      expect(
        (
          await fetch(`${app.url}/api/approvals/decide`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: request.id, decision: 'approved' }),
          })
        ).status
      ).toBe(401);

      const authorized = await fetch(`${app.url}/api/approvals`, {
        headers: { Authorization: 'Bearer zoveli-test-api-token-0123456789' },
      });
      expect(authorized.status).toBe(200);
      expect((await authorized.json()).pending).toHaveLength(1);

      const decided = await fetch(`${app.url}/api/approvals/decide`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer zoveli-test-api-token-0123456789',
        },
        body: JSON.stringify({ id: request.id, decision: 'approved' }),
      });
      expect(decided.status).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('validates the decision body and fails closed without a soul gate', async () => {
    const { host, request } = await soulHost();
    const app = await start(host);
    try {
      const badId = await fetch(`${app.url}/api/approvals/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: '', decision: 'approved' }),
      });
      expect(badId.status).toBe(400);

      const badDecision = await fetch(`${app.url}/api/approvals/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: request.id, decision: 'maybe' }),
      });
      expect(badDecision.status).toBe(400);

      const unknown = await fetch(`${app.url}/api/approvals/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'missing-id', decision: 'approved' }),
      });
      expect(unknown.status).toBe(409);
      expect((await unknown.json()).error).toMatch(/unknown approval/);
    } finally {
      await app.close();
    }

    const bare = new ZoveliHost({ eventLog: null });
    const bareApp = await start(bare);
    try {
      const listed = await fetch(`${bareApp.url}/api/approvals`);
      expect(await listed.json()).toMatchObject({
        ok: true,
        available: false,
        pending: [],
      });
      const decided = await fetch(`${bareApp.url}/api/approvals/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'anything', decision: 'approved' }),
      });
      expect(decided.status).toBe(409);
      expect((await decided.json()).error).toMatch(/not mounted/);
    } finally {
      await bareApp.close();
    }
  });
});
