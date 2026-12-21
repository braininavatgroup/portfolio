import { afterEach, describe, expect, it, vi } from 'vitest';
import { handlePortfolioTrafficMcp, TRAFFIC_MCP_PATH, type TrafficSources } from './portfolio-traffic-mcp';

const token = 'c'.repeat(64);
const now = new Date('2026-12-21T12:00:00Z');
const env = {
  PORTFOLIO_TRAFFIC_READ_TOKEN: token, CLOUDFLARE_API_TOKEN: 'cloudflare-secret',
  PORTFOLIO_ASSIGNMENTS_READ_TOKEN: 'd'.repeat(64), JOB_SEARCH_ASSIGNMENTS: {} as Fetcher,
};
const row = (session: string, timestamp: string, action: string, extra = {}) => ({
  schema: 'v2', session_id: session, timestamp, action, country: 'US', city: 'Chicago', region_code: 'IL', device: 'desktop', ...extra,
});
const rows = [
  row('tab-anonymous', '2026-12-01 10:00:00', 'entry', { source: 'direct' }),
  row('tab-anonymous', '2026-12-01 10:00:05', 'content_attention', { content_id: 'infamous', active_seconds: 15 }),
  row('tab-anonymous', '2026-12-01 10:00:20', 'content_attention', { content_id: 'infamous', active_seconds: 30 }),
  row('tab-linked', '2026-12-02 10:00:00', 'entry', { campaign: 'abc123def456' }),
  row('tab-linked', '2026-12-02 10:01:00', 'contact_action', { campaign: 'abc123def456', contact_kind: 'cv' }),
];
function sources(overrides: Partial<TrafficSources> = {}): TrafficSources {
  return {
    events: vi.fn(async () => rows),
    site: vi.fn(async () => ({ dimensions: { refererHost: [] } })),
    assignments: async () => [{ campaignCode: 'abc123def456', channel: 'Email', person: { name: 'Example Person' }, company: 'Example Co', job: null }],
    ...overrides,
  };
}
function post(message: unknown, authorization = `Bearer ${token}`) {
  return new Request(`https://bradleyberkman.com${TRAFFIC_MCP_PATH}`, { method: 'POST', headers: { authorization }, body: JSON.stringify(message) });
}
async function call(name: string, args: unknown, from = sources(), environment: object = env) {
  const response = await handlePortfolioTrafficMcp(post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }), environment, from, now);
  return response!.json() as Promise<{ error?: { code: number }; result: { isError: boolean; content: [{ text: string }] } }>;
}
afterEach(() => vi.restoreAllMocks());

describe('portfolio traffic MCP route', () => {
  it('refuses every caller without its own token and reads nothing', async () => {
    const from = sources();
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_visits' } };
    for (const authorization of ['', `Bearer ${'e'.repeat(64)}`, token]) {
      expect((await handlePortfolioTrafficMcp(post(list, authorization), env, from, now))?.status).toBe(401);
    }
    expect((await handlePortfolioTrafficMcp(post(list), {}, from, now))?.status).toBe(401);
    expect(from.events).not.toHaveBeenCalled();
    expect(await handlePortfolioTrafficMcp(new Request('https://bradleyberkman.com/'), env, from, now)).toBeNull();
  });

  it('speaks the handshake and lists only the two read-only tools', async () => {
    const send = async (message: unknown) => (await handlePortfolioTrafficMcp(post(message), env, sources(), now))!;
    const hello = await (await send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })).json();
    expect(hello).toMatchObject({ result: { protocolVersion: '2025-03-26' } });
    expect((await send({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    const listed = await (await send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json() as { result: { tools: Array<{ name: string; annotations: { readOnlyHint: boolean } }> } };
    expect(listed.result.tools.map((tool) => tool.name)).toEqual(['list_visits', 'get_site_traffic']);
    expect(listed.result.tools.every((tool) => tool.annotations.readOnlyHint)).toBe(true);
  });

  it('returns anonymous and linked visits, newest first, without raw session ids', async () => {
    const from = sources();
    const answer = await call('list_visits', { days: 30 }, from);
    const text = answer.result.content[0].text;
    const value = JSON.parse(text);
    expect(from.events).toHaveBeenCalledWith('cloudflare-secret', { start: '2026-11-22T00:00:00.000Z', end: '2026-12-21T23:59:59.000Z' });
    expect(value).toMatchObject({ totalVisits: 2, eventsTruncated: false, assignedLinkNames: 'available' });
    expect(value.visits[0]).toMatchObject({ assignedLink: { person: 'Example Person', company: 'Example Co' }, contactClicks: ['cv'] });
    expect(value.visits[1]).toMatchObject({ assignedLink: null, activeSeconds: 30, location: { city: 'Chicago', region: 'IL', country: 'US' } });
    expect(text).not.toMatch(/tab-anonymous|tab-linked|cloudflare-secret/);
  });

  it('keeps visits but says when link names could not be read', async () => {
    const answer = await call('list_visits', {}, sources({ assignments: async () => { throw new Error('board down'); } }));
    const value = JSON.parse(answer.result.content[0].text);
    expect(value).toMatchObject({ totalVisits: 2, assignedLinkNames: 'unavailable' });
    expect(value.visits[0]).toMatchObject({ campaignCode: 'abc123def456', assignedLink: null });
  });

  it('reports a failed read as an error, never as no visits', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = sources({ events: async () => { throw new Error('detail'); }, site: async () => { throw new Error('detail'); } });
    for (const name of ['list_visits', 'get_site_traffic']) {
      const answer = await call(name, {}, failing);
      expect(answer.result.isError).toBe(true);
      expect(answer.result.content[0].text).not.toContain('detail');
    }
    expect((await call('list_visits', {}, sources(), { PORTFOLIO_TRAFFIC_READ_TOKEN: token })).result.isError).toBe(true);
  });

  it('accepts a bounded number of days and no other input', async () => {
    const from = sources();
    for (const args of [{ days: 91 }, { days: 0 }, { days: '7' }, { query: 'SELECT 1' }]) {
      expect((await call('list_visits', args, from)).error?.code).toBe(-32602);
    }
    expect((await call('get_site_traffic', { days: 11 }, from)).error?.code).toBe(-32602);
    expect((await call('toString', {}, from)).error?.code).toBe(-32602);
    expect(from.events).not.toHaveBeenCalled();
    expect((await call('get_site_traffic', {}, from)).result.isError).toBe(false);
  });
});
