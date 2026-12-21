// The site's own traffic as two read-only MCP tools, for the BiV MCP portal.
//
// The portal is the only intended caller: it signs people in through Cloudflare
// Access and sends this route's bearer token. The token reads traffic and
// nothing else. The Cloudflare API token stays inside the Worker, and a caller
// chooses a number of days, never a query.
//
// Stateless Streamable HTTP: one JSON-RPC message per POST, one JSON answer.

import content from '../content/portfolio-content.json';
import { contentCatalogFromPortfolioContent, partitionJourneys } from '../scripts/portfolio-insights-intelligence.mjs';
import { readInsightEventRows, windowForDays } from '../scripts/portfolio-insights-report.mjs';
import { liveFetchers } from '../scripts/portfolio-insights-sources.mjs';
import { internalJson, matchesSecret } from './internal-read';
import { fetchBoundPortfolioAssignments } from './portfolio-assignment-binding';

export type PortfolioTrafficMcpEnv = {
  PORTFOLIO_TRAFFIC_READ_TOKEN?: string;
  CLOUDFLARE_API_TOKEN?: string;
  PORTFOLIO_ASSIGNMENTS_READ_TOKEN?: string;
  JOB_SEARCH_ASSIGNMENTS?: Fetcher;
};

type Range = { start: string; end: string };
export type TrafficSources = {
  events: (token: string, range: Range) => Promise<unknown>;
  site: (token: string, range: Range) => Promise<unknown>;
  assignments: (binding: Fetcher, token: string) => Promise<Assignment[]>;
};
type Assignment = {
  campaignCode: string;
  channel: string;
  person: { name: string } | null;
  company: string | null;
  job: { title: string } | null;
};

const liveSources: TrafficSources = {
  events: liveFetchers.insightEvents,
  site: liveFetchers.cloudflare,
  assignments: fetchBoundPortfolioAssignments,
};

export const TRAFFIC_MCP_PATH = '/internal/portfolio-mcp';
const MAX_BODY_BYTES = 16 * 1_024;
const MAX_VISITS = 200;
const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function daysInput(maximum: number, fallback: number) {
  return {
    type: 'object',
    properties: { days: { type: 'integer', minimum: 1, maximum, default: fallback, description: 'UTC calendar days to read, ending today.' } },
    additionalProperties: false,
  };
}

const TOOLS = {
  list_visits: {
    maximum: 90, fallback: 30,
    description: `Every recorded visit to bradleyberkman.com, newest first (at most ${MAX_VISITS}): when, network city and country, device, entry source, what was opened in order, active reading seconds, and evidence, CV or contact clicks. One visit is one browser tab session. Visitors are anonymous; assignedLink names the link that was used, not the person who used it. Goes back about 90 days.`,
    read: listVisits,
  },
  get_site_traffic: {
    maximum: 10, fallback: 7,
    description: 'Site-wide traffic for bradleyberkman.com from Cloudflare: daily pageloads and visits, referrers, pages, countries, devices and browsers, plus edge requests by crawler, scanner and status. Includes the owner\'s own devices and bots. Referrer data goes back about 10 days.',
    read: getSiteTraffic,
  },
};

type ReadContext = { env: PortfolioTrafficMcpEnv; token: string; days: number; range: Range; sources: TrafficSources };

async function readAssignments({ env, sources }: ReadContext) {
  if (!env.JOB_SEARCH_ASSIGNMENTS || !env.PORTFOLIO_ASSIGNMENTS_READ_TOKEN) return null;
  try {
    const rows = await sources.assignments(env.JOB_SEARCH_ASSIGNMENTS, env.PORTFOLIO_ASSIGNMENTS_READ_TOKEN);
    return new Map(rows.map((row) => [row.campaignCode, row]));
  } catch {
    // allow-default: visits still answer without link names, and assignedLinkNames says they are unavailable (test: worker/portfolio-traffic-mcp.test.ts)
    return null;
  }
}

async function listVisits(context: ReadContext) {
  const { events, truncated } = readInsightEventRows(await context.sources.events(context.token, context.range));
  const { journeys, diagnostics } = partitionJourneys(events);
  const assignments = await readAssignments(context);
  const catalog = contentCatalogFromPortfolioContent(content);
  const label = (id: string) => catalog[`record:${id}`]?.label ?? catalog[`thread:${id}`]?.label ?? id;

  const visits = journeys.map((journey) => {
    const attention = new Map<string, number>();
    for (const event of journey.events) {
      // Each attention event is a running total, so the largest one counts.
      if (event.action === 'content_attention') {
        attention.set(event.contentId, Math.max(attention.get(event.contentId) ?? 0, event.activeSeconds));
      }
    }
    const assignment = journey.campaignCode ? assignments?.get(journey.campaignCode) : undefined;
    return {
      startedAt: journey.entryAt,
      lastEventAt: journey.events[journey.events.length - 1].timestamp,
      location: { city: journey.geo.city, region: journey.geo.regionCode, country: journey.geo.country },
      device: journey.device,
      entrySource: journey.events.find((event) => event.action === 'entry')?.source || 'unknown',
      campaignCode: journey.campaignCode,
      assignedLink: assignment
        ? { person: assignment.person?.name ?? null, company: assignment.company, job: assignment.job?.title ?? null, channel: assignment.channel }
        : null,
      activeSeconds: [...attention.values()].reduce((sum, seconds) => sum + seconds, 0),
      reading: [...attention].map(([id, seconds]) => ({ content: label(id), activeSeconds: seconds })),
      contactClicks: journey.contactKinds,
      steps: journey.events.filter((event) => event.action !== 'content_attention').map((event) => ({
        at: event.timestamp, action: event.action,
        content: event.contentId ? label(event.contentId) : null,
        target: event.targetId ? label(event.targetId) : null,
        contact: event.contactKind || null,
      })),
    };
  }).reverse();

  return {
    window: context.range,
    totalVisits: visits.length,
    returnedVisits: Math.min(visits.length, MAX_VISITS),
    // The query reads oldest first, so a full page is missing the newest events.
    eventsTruncated: truncated,
    assignedLinkNames: assignments ? 'available' : 'unavailable',
    eventsNotInAVisit: diagnostics.events - journeys.reduce((sum, journey) => sum + journey.events.length, 0),
    visits: visits.slice(0, MAX_VISITS),
  };
}

async function getSiteTraffic({ sources, token, range }: ReadContext) {
  return { window: range, traffic: await sources.site(token, range) };
}

function rpcResult(id: unknown, result: unknown) {
  return internalJson({ jsonrpc: '2.0', id, result });
}

function rpcError(id: unknown, code: number, message: string, status = 200) {
  return internalJson({ jsonrpc: '2.0', id, error: { code, message } }, status);
}

function toolAnswer(id: unknown, value: unknown, isError = false) {
  return rpcResult(id, { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }], isError });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function callTool(id: unknown, params: Record<string, unknown>, env: PortfolioTrafficMcpEnv, sources: TrafficSources, now: Date) {
  const name = params.name;
  if (typeof name !== 'string' || !Object.hasOwn(TOOLS, name)) return rpcError(id, -32602, 'Unknown tool');
  const tool = TOOLS[name as keyof typeof TOOLS];
  const args = params.arguments ?? {};
  if (!isRecord(args) || Object.keys(args).some((key) => key !== 'days')) return rpcError(id, -32602, 'The only argument is days');
  const days = args.days ?? tool.fallback;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > tool.maximum) {
    return rpcError(id, -32602, `days must be a whole number from 1 to ${tool.maximum}`);
  }
  if (!env.CLOUDFLARE_API_TOKEN) return toolAnswer(id, 'Traffic is unavailable: the Worker has no Cloudflare analytics token.', true);
  try {
    return toolAnswer(id, await tool.read({ env, token: env.CLOUDFLARE_API_TOKEN, days, range: windowForDays(days, now), sources }));
  } catch (error) {
    // The detail goes to the Worker's log; the caller learns only that the read failed.
    console.error(JSON.stringify({ job: 'portfolio-traffic-mcp', tool: name, error: error instanceof Error ? error.message : 'unknown' }));
    return toolAnswer(id, 'Traffic is unavailable: the Cloudflare analytics read failed. This is not an empty result.', true);
  }
}

export async function handlePortfolioTrafficMcp(
  request: Request,
  env: PortfolioTrafficMcpEnv,
  sources: TrafficSources = liveSources,
  now = new Date(),
): Promise<Response | null> {
  if (new URL(request.url).pathname !== TRAFFIC_MCP_PATH) return null;
  const bearer = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  if (!(await matchesSecret(bearer, env.PORTFOLIO_TRAFFIC_READ_TOKEN))) return internalJson({ error: 'Unauthorized' }, 401);
  if (request.method !== 'POST') return internalJson({ error: 'Method not allowed' }, 405);

  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) return rpcError(null, -32600, 'Request is too large', 413);
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return rpcError(null, -32700, 'Request is not JSON', 400);
  }
  if (!isRecord(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return rpcError(null, -32600, 'Expected one JSON-RPC request', 400);
  }
  if (message.id === undefined) return new Response(null, { status: 202, headers: { 'Cache-Control': 'no-store' } });

  const params = isRecord(message.params) ? message.params : {};
  switch (message.method) {
    case 'initialize': {
      const requested = params.protocolVersion;
      return rpcResult(message.id, {
        protocolVersion: typeof requested === 'string' && PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'portfolio-traffic', version: '1.0.0' },
      });
    }
    case 'ping':
      return rpcResult(message.id, {});
    case 'tools/list':
      return rpcResult(message.id, {
        tools: Object.entries(TOOLS).map(([name, tool]) => ({
          name, description: tool.description, inputSchema: daysInput(tool.maximum, tool.fallback), annotations: readOnly,
        })),
      });
    case 'tools/call':
      return callTool(message.id, params, env, sources, now);
    default:
      return rpcError(message.id, -32601, 'Method not found');
  }
}
