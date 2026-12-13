// The Conductor Preview button's command: serves the portfolio from the Vite
// dev server on 127.0.0.1 at the port it is given and runs until stopped.
// The port is the last argument, or PORT when there is none.
// It needs no credentials: the dev server only requires OPENAI_API_KEY to be
// set, so a placeholder stands in when none is, and the Keychain is never read.
// A chat message would be refused by the provider; opening the page sends none.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const PLACEHOLDER_OPENAI_API_KEY = "sk-preview-placeholder-not-a-real-key";

export function resolvePort(argv, environment) {
  const raw = argv.at(-1) ?? environment.PORT ?? "";
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port < 1 || port > 65535) {
    throw new Error(
      `Pass the port as the last argument or set PORT (got ${JSON.stringify(raw)}).`,
    );
  }
  return port;
}

function main() {
  const port = resolvePort(process.argv.slice(2), process.env);
  const vinext = fileURLToPath(
    new URL("../node_modules/.bin/vinext", import.meta.url),
  );
  const child = spawn(
    vinext,
    ["dev", "--hostname", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      env: {
        ...process.env,
        OPENAI_API_KEY:
          process.env.OPENAI_API_KEY?.trim() || PLACEHOLDER_OPENAI_API_KEY,
        WRANGLER_LOG_PATH:
          process.env.WRANGLER_LOG_PATH ?? ".wrangler/wrangler.log",
      },
      stdio: "inherit",
    },
  );
  child.once("error", (error) => {
    console.error(`Could not start the preview server: ${error.message}`);
    process.exitCode = 1;
  });
  child.once("exit", (code, signal) => {
    process.exitCode = signal ? 1 : (code ?? 1);
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.once(signal, () => child.kill(signal));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
