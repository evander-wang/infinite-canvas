import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("普通代理显式允许鉴权头，同步代理回显请求头", async t => {
    const upstream = createServer((req, res) => res.end(req.headers.authorization));
    upstream.listen(0, "127.0.0.1");
    await once(upstream, "listening");
    t.after(() => new Promise(resolve => upstream.close(resolve)));
    const target = `http://127.0.0.1:${upstream.address().port}/models`;
    const child = spawn(process.execPath, [fileURLToPath(new URL("./index.js", import.meta.url)), "--host", "127.0.0.1", "--port", "0"], { stdio: ["ignore", "pipe", "inherit"] });
    t.after(() => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const exited = once(child, "exit");
        child.kill();
        return exited;
    });
    const lines = createInterface({ input: child.stdout });
    const [ready] = await once(lines, "line", { signal: AbortSignal.timeout(10000) });
    lines.close();
    const address = ready.match(/listening on (http:\/\/127\.0\.0\.1:\d+)/)[1];
    const requested = "authorization, content-type";
    const preflight = url => fetch(url, { method: "OPTIONS", headers: { "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": requested } });
    const ordinary = await preflight(address + "/" + target);
    assert.equal(ordinary.status, 204);
    assert.ok(ordinary.headers.get("access-control-allow-headers").toLowerCase().split(/,\s*/).includes("authorization"));
    const scoped = await preflight(address + "/_sync/" + encodeURIComponent(target));
    assert.equal(scoped.status, 204);
    assert.equal(scoped.headers.get("access-control-allow-headers"), requested);
    assert.equal(scoped.headers.get("vary"), "Access-Control-Request-Headers");
    const response = await fetch(address + "/" + target, { headers: { Authorization: "Bearer fixture" } });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "Bearer fixture");
});
