import { describe, expect, it } from 'vitest';
import { ZoveliHost } from '../../packages/host/src/index';
import { zoveliSoul } from '../../packages/soul/src/index';
import { definePlugin } from '../../packages/shim-dsh-core/src/index';
import {
  MCP_APPROVAL_ACTOR,
  McpApprovalError,
  runToolWithApproval,
  type ElicitationClient,
} from '../../apps/cli/src/mcp-approval';

function probePlugin(calls: any[]) {
  return definePlugin({
    name: 'mcp-approval-probe',
    setup(ctx) {
      ctx.register('probe-tools', [
        {
          name: 'memory_delete_note',
          parameters: {
            type: 'object',
            properties: { title: { type: 'string' } },
            required: ['title'],
          },
          async execute(args: any) {
            calls.push(args);
            return { deleted: args.title };
          },
        },
        {
          name: 'memory_read_note',
          parameters: {
            type: 'object',
            properties: { title: { type: 'string' } },
            required: ['title'],
          },
          async execute(args: any) {
            calls.push(args);
            return { content: args.title };
          },
        },
      ]);
    },
  });
}

function setup() {
  const calls: any[] = [];
  const host = new ZoveliHost({ eventLog: null });
  host.mount([zoveliSoul, probePlugin(calls)]);
  return { host, calls };
}

type ElicitResponse = Awaited<ReturnType<ElicitationClient['elicitInput']>>;

function clientWith(response: ElicitResponse | (() => ElicitResponse)) {
  const prompts: Parameters<ElicitationClient['elicitInput']>[0][] = [];
  const client: ElicitationClient = {
    getClientCapabilities: () => ({ elicitation: {} }),
    async elicitInput(params) {
      prompts.push(params);
      return typeof response === 'function' ? response() : response;
    },
  };
  return { client, prompts };
}

function approvals(host: ZoveliHost): any {
  return (host.ctx.get('soul') as any).approvals;
}

describe('MCP elicitation approvals', () => {
  it('asks the person, records an approval, and runs the exact call once', async () => {
    const { host, calls } = setup();
    const { client, prompts } = clientWith({ action: 'accept', content: { approve: true } });

    const result = await runToolWithApproval(host, client, 'memory_delete_note', {
      title: 'Draft',
    });

    expect(result).toEqual({ deleted: 'Draft' });
    expect(calls).toEqual([{ title: 'Draft' }]);
    expect(prompts).toHaveLength(1);
    expect(prompts[0].message).toContain('memory_delete_note');
    expect(prompts[0].message).toContain('deletes a note from the knowledge store');
    expect(prompts[0].message).toContain('"title":"Draft"');
    expect(prompts[0].requestedSchema.required).toEqual(['approve']);

    const list = approvals(host).list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      kind: 'destructive',
      status: 'consumed',
      decidedBy: MCP_APPROVAL_ACTOR,
    });
  });

  it('fails closed when the person declines', async () => {
    const { host, calls } = setup();
    const { client } = clientWith({ action: 'decline' });

    await expect(
      runToolWithApproval(host, client, 'memory_delete_note', { title: 'Draft' })
    ).rejects.toThrow(/declined approval/);
    expect(calls).toHaveLength(0);
    expect(approvals(host).list()[0]).toMatchObject({
      status: 'denied',
      decidedBy: MCP_APPROVAL_ACTOR,
    });
  });

  it('treats cancel and a negative confirmation as refusal', async () => {
    const first = setup();
    const cancelled = clientWith({ action: 'cancel' }).client;
    await expect(
      runToolWithApproval(first.host, cancelled, 'memory_delete_note', { title: 'Draft' })
    ).rejects.toThrow(/cancelled approval/);
    expect(first.calls).toHaveLength(0);

    const second = setup();
    const negative = clientWith({ action: 'accept', content: { approve: false } }).client;
    await expect(
      runToolWithApproval(second.host, negative, 'memory_delete_note', { title: 'Draft' })
    ).rejects.toThrow(/declined approval/);
    expect(second.calls).toHaveLength(0);
  });

  it('fails closed with desktop and CLI guidance when elicitation is unsupported', async () => {
    const { host, calls } = setup();
    let elicitations = 0;
    const client: ElicitationClient = {
      getClientCapabilities: () => ({}),
      async elicitInput() {
        elicitations += 1;
        return { action: 'accept', content: { approve: true } };
      },
    };

    const error = await runToolWithApproval(host, client, 'memory_delete_note', {
      title: 'Draft',
    }).catch((e) => e);

    expect(error).toBeInstanceOf(McpApprovalError);
    expect(error.message).toMatch(/desktop Approvals panel/);
    expect(error.message).toMatch(/CLI \(\/approvals/);
    expect(error.message).toMatch(/soul_approval_request/);
    expect(error.message).toMatch(/__approval/);
    expect(elicitations).toBe(0);
    expect(calls).toHaveLength(0);
    expect(approvals(host).list()).toHaveLength(0);
  });

  it('passes an existing approval id to the host gate without re-prompting', async () => {
    const { host, calls } = setup();
    const request = (await host.runTool('soul_approval_request', {
      kind: 'destructive',
      summary: 'Delete the note titled Draft.',
      tool: 'memory_delete_note',
      args: { title: 'Draft' },
    })) as any;
    approvals(host).decide(request.id, 'approved', 'person');

    let elicitations = 0;
    const client: ElicitationClient = {
      getClientCapabilities: () => ({ elicitation: {} }),
      async elicitInput() {
        elicitations += 1;
        return { action: 'accept', content: { approve: true } };
      },
    };

    const result = await runToolWithApproval(host, client, 'memory_delete_note', {
      title: 'Draft',
      __approval: request.id,
    });

    expect(result).toEqual({ deleted: 'Draft' });
    expect(calls).toEqual([{ title: 'Draft' }]);
    expect(elicitations).toBe(0);
  });

  it('never bypasses the host gate for an invalid direct id', async () => {
    const { host, calls } = setup();
    let elicitations = 0;
    const client: ElicitationClient = {
      getClientCapabilities: () => ({ elicitation: {} }),
      async elicitInput() {
        elicitations += 1;
        return { action: 'accept', content: { approve: true } };
      },
    };

    await expect(
      runToolWithApproval(host, client, 'memory_delete_note', {
        title: 'Draft',
        __approval: 'not-a-real-id',
      })
    ).rejects.toThrow(/approval refused/);
    expect(elicitations).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('leaves ungated tools alone', async () => {
    const { host, calls } = setup();
    let elicitations = 0;
    const client: ElicitationClient = {
      getClientCapabilities: () => ({}),
      async elicitInput() {
        elicitations += 1;
        return { action: 'accept', content: { approve: true } };
      },
    };

    expect(await runToolWithApproval(host, client, 'memory_read_note', { title: 'Draft' })).toEqual({
      content: 'Draft',
    });
    expect(calls).toEqual([{ title: 'Draft' }]);
    expect(elicitations).toBe(0);
  });

  it('refuses a gated call when the soul gate is absent', async () => {
    const calls: any[] = [];
    const host = new ZoveliHost({ eventLog: null });
    host.mount([probePlugin(calls)]);
    const { client } = clientWith({ action: 'accept', content: { approve: true } });

    await expect(
      runToolWithApproval(host, client, 'memory_delete_note', { title: 'Draft' })
    ).rejects.toThrow(/soul approval gate is unavailable/);
    expect(calls).toHaveLength(0);
  });

  it('fails closed when the elicitation transport errors', async () => {
    const { host, calls } = setup();
    const client: ElicitationClient = {
      getClientCapabilities: () => ({ elicitation: {} }),
      async elicitInput() {
        throw new Error('transport closed');
      },
    };

    await expect(
      runToolWithApproval(host, client, 'memory_delete_note', { title: 'Draft' })
    ).rejects.toThrow(/approval prompt failed.*transport closed/);
    expect(calls).toHaveLength(0);
    expect(approvals(host).list()[0]).toMatchObject({ status: 'denied' });
  });
});
