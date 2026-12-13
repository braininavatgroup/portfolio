// Guards the Conductor Preview button's command (`npm run preview -- <port>`,
// BIV-2219): a failure here means the button would show a page that does not
// load. Owned by this repository; retire it with the preview script.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import test from "node:test";
import { resolvePort } from "../scripts/portfolio-preview.mjs";

const READY_TIMEOUT_MS = 120_000;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

// fetch cannot set Host, which is how a Tailscale serve request differs.
function get(port, host) {
  return new Promise((resolve, reject) => {
    const request = http.get(
      { host: "127.0.0.1", port, path: "/", headers: { host, accept: "text/html" } },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            type: response.headers["content-type"] ?? "",
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    request.setTimeout(READY_TIMEOUT_MS, () => request.destroy(new Error("request timed out")));
    request.once("error", reject);
  });
}

test("the port is the last argument, else PORT, and must be a port", () => {
  assert.equal(resolvePort(["4173"], {}), 4173);
  assert.equal(resolvePort([], { PORT: "5000" }), 5000);
  assert.equal(resolvePort(["4173"], { PORT: "5000" }), 4173);
  for (const bad of [[], ["abc"], ["0"], ["70000"]]) {
    assert.throws(() => resolvePort(bad, {}), /last argument or set PORT/);
  }
});

test("the preview command serves the real page on 127.0.0.1, also under a .ts.net host, with no credentials", async () => {
  const port = await freePort();
  const environment = { ...process.env };
  delete environment.OPENAI_API_KEY;
  delete environment.PORT;
  const child = spawn("npm", ["run", "--silent", "preview", "--", String(port)], {
    env: environment,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let exited = null;
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  child.once("exit", (code, signal) => (exited = { code, signal }));
  try {
    const deadline = Date.now() + READY_TIMEOUT_MS;
    let page;
    while (!page) {
      assert.equal(exited, null, `preview exited before it answered: ${JSON.stringify(exited)}\n${output}`);
      assert.ok(Date.now() < deadline, `preview did not answer on ${port} in time\n${output}`);
      try {
        page = await get(port, `127.0.0.1:${port}`);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    for (const [label, response] of [
      ["127.0.0.1", page],
      ["a Tailscale serve host", await get(port, "bradleys-mac.tail1234.ts.net")],
    ]) {
      assert.equal(response.status, 200, `${label}: status\n${output}`);
      assert.match(response.type, /text\/html/, `${label}: content type`);
      assert.match(response.body, /<title>Bradley Berkman \|/, `${label}: the portfolio's own title`);
    }
  } finally {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // The group is already gone.
    }
    await new Promise((resolve) => {
      if (exited) return resolve();
      child.once("exit", resolve);
      setTimeout(() => {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // Gone between the check and the kill.
        }
        resolve();
      }, 10_000).unref();
    });
  }
});
