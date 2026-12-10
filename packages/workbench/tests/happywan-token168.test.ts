import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { runScript, type ScriptHost } from "@infinite-canvas/model-runtime/script";

const script = readFileSync(new URL("../../../scripts/happywan-token168.js", import.meta.url), "utf8");
const gateway = "https://gateway.example";
const taskId = "task:1";
const options = { mode: "frames", resolution: "720p", seconds: "4", ratio: "9:16", generateAudio: false, watermark: false };

test("HappyWan 经画布运行时提交、查询和下载", async (t) => {
    let reply: unknown;
    const requests: { method?: string; url?: string; headers: IncomingHttpHeaders; body: string }[] = [];
    const server = createServer(async (req, res) => {
        requests.push({ method: req.method, url: req.url, headers: req.headers, body: await text(req) });
        if (reply instanceof Buffer) {
            res.setHeader("content-type", "video/mp4");
            res.end(reply);
        } else {
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify(reply));
        }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => { server.closeAllConnections(); server.close(); });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const host: ScriptHost = {
        mapUrl: (target) => {
            const url = new URL(target);
            return `http://127.0.0.1:${address.port}/${url.host}${url.pathname}${url.search}`;
        },
        toNvwaUrl: async (_, kind) => "https://media.example/" + kind,
        toPublicUrl: async () => "https://media.example/audio",
        toBlob: async () => assert.fail("意外读取素材"),
        toDataUrl: async () => assert.fail("意外转换素材"),
    };
    function run(input: { taskId?: string; images?: string[]; videos?: string[]; audios?: string[] } = {}, model = "happywan") {
        return runScript({
            script, capability: "video", prompt: "fixture", options, ...input,
            config: { model, baseUrl: gateway + "/v1", apiKey: "test-only", systemPrompt: "", reasoningEffort: "auto" },
        }, host);
    }

    await t.test("标准版文生与 Prime 首尾帧、多素材参考使用同一提交接口", async () => {
        reply = { output: { task_id: taskId, task_status: "PENDING" } };
        assert.deepEqual(await run(), { id: taskId });
        const request = requests.at(-1)!;
        assert.equal(request.method, "POST");
        assert.equal(request.url, "/gateway.example/v1/dashscope/services/aigc/video-generation/video-synthesis");
        assert.equal(request.headers.authorization, "Bearer test-only");
        assert.equal(request.headers["x-dashscope-async"], "enable");
        assert.match(String(request.headers["content-type"]), /application\/json/);
        assert.deepEqual(JSON.parse(request.body), {
            model: "happywan", input: { prompt: "fixture" },
            parameters: { reference_task_type: "auto", resolution: "720P", duration: 4, ratio: "9:16", audio: false, watermark: false },
        });
        await run({ images: ["a", "b"] }, "happywan-prime");
        const frames = JSON.parse(requests.at(-1)!.body);
        assert.equal(frames.model, "happywan-prime");
        assert.equal(frames.parameters.reference_task_type, "auto");
        assert.equal(frames.parameters.ratio, "adaptive");
        assert.deepEqual(frames.input.media.map((item: { type: string }) => item.type), ["first_frame", "last_frame"]);
        await run({ images: ["a"], videos: ["v"], audios: ["s"] }, "happywan-prime");
        const references = JSON.parse(requests.at(-1)!.body);
        assert.equal(references.parameters.reference_task_type, "reference");
        assert.deepEqual(references.input.media, [
            { type: "reference_image", url: "https://media.example/image" },
            { type: "reference_video", url: "https://media.example/video" },
            { type: "reference_audio", url: "https://media.example/audio" },
        ]);
    });

    await t.test("原任务恢复、失败与不确定提交", async () => {
        const count = requests.length;
        for (const status of ["PENDING", "RUNNING", "UNKNOWN"]) {
            reply = { output: { task_id: taskId, task_status: status } };
            assert.deepEqual(await run({ taskId }), { status: "pending" });
        }
        reply = { output: { task_id: taskId, task_status: "FAILED", message: "模拟错误" } };
        assert.deepEqual(await run({ taskId }), { status: "failed", message: "模拟错误" });
        reply = { output: { task_id: "another", task_status: "SUCCEEDED", video_url: gateway + "/result" } };
        await assert.rejects(run({ taskId }), /MODEL_RESULT_MISSING/);
        reply = { output: { task_id: taskId, task_status: "SUCCEEDED" } };
        await assert.rejects(run({ taskId }), /MODEL_RESULT_MISSING/);
        assert.equal(requests.length - count, 6);
        for (const request of requests.slice(count)) {
            assert.equal(request.method, "GET");
            assert.equal(request.url, "/gateway.example/v1/dashscope/tasks/task%3A1");
            assert.equal(request.headers.authorization, "Bearer test-only");
        }
        reply = {};
        await assert.rejects(run(), /SCRIPT_VIDEO_CREATE_UNCERTAIN/);
        assert.equal(requests.length - count, 7);
    });

    await t.test("从 output.video_url 下载字节，只有同源地址携带渠道凭据", async () => {
        for (const origin of ["https://cdn.example", gateway]) {
            const url = origin + "/signed/video.mp4?sig=sample";
            reply = { output: { task_id: taskId, task_status: "SUCCEEDED", video_url: url } };
            const downloadHost = {
                ...host,
                mapUrl: (target: string) => {
                    if (target === url) reply = Buffer.from("video fixture");
                    return host.mapUrl(target);
                },
            };
            const result = await runScript<{ status: string; result: Blob }>({
                script, capability: "video", taskId,
                config: { model: "happywan", baseUrl: gateway, apiKey: "test-only", systemPrompt: "", reasoningEffort: "auto" },
            }, downloadHost);
            assert.equal(result.status, "completed");
            assert.equal(result.result.type, "video/mp4");
            assert.equal(await result.result.text(), "video fixture");
            assert.equal(requests.at(-1)!.url, "/" + new URL(origin).host + "/signed/video.mp4?sig=sample");
            assert.equal(requests.at(-1)!.headers.authorization, origin === gateway ? "Bearer test-only" : undefined);
        }
    });
});
