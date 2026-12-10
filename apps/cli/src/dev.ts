import { existsSync } from "node:fs";
import { runCli } from "./cli.js";
import { createDevWeb } from "./dev-web.js";

const nvwaEnv = new URL("../.env.nvwa", import.meta.url);
if (existsSync(nvwaEnv)) process.loadEnvFile(nvwaEnv);

await runCli({ create: createDevWeb }, import.meta.url);
