/** Cloudflare Worker entry point for the portfolio. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { throwIfErrorProbe, type ErrorProbeEnv } from "./error-probe";
import { handleFamilyWalkthrough } from "./family-walkthrough";
import { withoutPhantomBody } from "./inbound-request";
import { withPublicPortfolio } from "./public-portfolio";
import {
  withDesignGallery,
  type DesignGalleryEnv,
} from "./design-gallery";
import {
  handlePortfolioFeedbackAdmin,
  withPortfolioFeedback,
  type PortfolioFeedbackEnv,
} from "./portfolio-feedback";
import {
  describeRun,
  handlePortfolioInsights,
  runScheduledInsights,
  type PortfolioInsightsEnv,
} from "./portfolio-insights-job";

export { PortfolioChatBudgetObject } from "./portfolio-chat-budget";
export { PortfolioFeedbackObject } from "./portfolio-feedback-store";
import { handlePortfolioActivity } from './portfolio-activity';
import { handlePortfolioTrafficMcp, type PortfolioTrafficMcpEnv } from './portfolio-traffic-mcp';
import { handlePortfolioAssignmentHealth } from './portfolio-assignment-health';

type WorkerEnv = Omit<Cloudflare.Env, "ASSETS" | "IMAGES"> &
  { PORTFOLIO_ACTIVITY_READ_TOKEN?: string } &
  Partial<Pick<Cloudflare.Env, "ASSETS" | "IMAGES">> &
  PortfolioFeedbackEnv &
  PortfolioInsightsEnv &
  PortfolioTrafficMcpEnv &
  DesignGalleryEnv &
  ErrorProbeEnv;
type ImageOutputFormat = Parameters<ImageTransformer["output"]>[0]["format"];

async function serveApplication(
  request: Request,
  env: WorkerEnv,
  ctx: ExecutionContext,
) {
  const url = new URL(request.url);

  const assets = env.ASSETS;
  const images = env.IMAGES;
  if (url.pathname === "/_vinext/image" && assets && images) {
    const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
    return handleImageOptimization(request, {
      fetchAsset: (path) => assets.fetch(new Request(new URL(path, request.url))),
      transformImage: async (body, { width, format, quality }) => {
        const result = await images.input(body).transform(width > 0 ? { width } : {}).output({
          format: format as ImageOutputFormat,
          quality,
        });
        return result.response();
      },
    }, allowedWidths);
  }

  if ((request.method === "GET" || request.method === "HEAD") && env.ASSETS) {
    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status !== 404) {
      return assetResponse;
    }
  }

  return handler.fetch(request, env, ctx);
}

const worker = {
  async fetch(
    inbound: Request,
    env: WorkerEnv,
    ctx: ExecutionContext,
  ): Promise<Response> {
    throwIfErrorProbe(inbound, env);
    // A bodyless GET or HEAD that still declares Content-Length made the app
    // router throw, which Cloudflare answered with its own error page. Dropping
    // the claim here keeps every layer below working on a coherent request.
    const request = withoutPhantomBody(inbound);
    // The insights dashboard is a different site on a different hostname, with
    // its own Cloudflare Access gate. It answers before every portfolio handler
    // so none of them can route around that gate.
    const insights = await handlePortfolioInsights(request, env);
    if (insights) return insights;
    const walkthrough = await handleFamilyWalkthrough(request, env.FAMILY_WALKTHROUGH);
    if (walkthrough) return walkthrough;
    const activity = await handlePortfolioActivity(request, env);
    if (activity) return activity;
    const traffic = await handlePortfolioTrafficMcp(request, env);
    if (traffic) return traffic;
    const assignmentHealth = await handlePortfolioAssignmentHealth(request, env);
    if (assignmentHealth) return assignmentHealth;
    // The internal reads above and the feedback digest each authenticate with
    // their own token; every other route is public.
    const admin = await handlePortfolioFeedbackAdmin(request, env);
    if (admin) return admin;
    return withPortfolioFeedback(request, env, () =>
      withPublicPortfolio(request, () =>
        withDesignGallery(request, env, () =>
          serveApplication(request, env, ctx),
        ),
      ),
    );
  },

  // The daily insights run. A partial run is a successful run — each source
  // keeps its own last-known-good value, and the dashboard says which sections
  // are stale — but a run that could not fill a dashboard at all is a failure,
  // and has to surface as one: the route would go on serving yesterday's page
  // while Cron Triggers showed green.
  async scheduled(_controller: ScheduledController, env: WorkerEnv): Promise<void> {
    const result = await runScheduledInsights(env);
    console.log(JSON.stringify({ job: "portfolio-insights", ...describeRun(result) }));
    if (result.exitCode !== 0) {
      throw new Error("portfolio-insights: no source, current or saved, could fill a dashboard");
    }
  },
};

export default worker;
