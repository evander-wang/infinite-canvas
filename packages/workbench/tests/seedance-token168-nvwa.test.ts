import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("../../../scripts/seedance-token168-nvwa.js", import.meta.url), "utf8");
const main = new Function(source + "\nreturn main;")();
const input = {
    model: "dreamina-seedance-2-0-260128", prompt: "fixture",
    images: ["asset://images/i"], videos: ["asset://media/v"], audios: [],
    options: { mode: "reference", seconds: "15", ratio: "16:9", resolution: "720p", generateAudio: true },
};

test("URL 模式将图和视频分别上传，再提交一次带角色的 HTTPS 引用", async () => {
    const uploaded: string[] = [];
    let creates = 0;
    const result = await main({ ...input, utils: {
        toNvwaUrl: async (url: string, kind: string) => {
            uploaded.push(url);
            return "https://cdn.example/" + kind;
        },
        http: { post: async (path: string, body: unknown) => {
            creates++;
            assert.equal(path, "/videos/url");
            assert.deepEqual(body, {
                model: input.model, content: [
                    { type: "text", text: "fixture" },
                    { type: "image_url", image_url: { url: "https://cdn.example/image" }, role: "reference_image" },
                    { type: "video_url", video_url: { url: "https://cdn.example/video" }, role: "reference_video" },
                ], duration: 15, ratio: "16:9", resolution: "720p", generate_audio: true, watermark: false,
            });
            return { output: { task_id: "task-1" } };
        } },
    } });
    assert.deepEqual(uploaded, [...input.images, ...input.videos]);
    assert.equal(creates, 1);
    assert.deepEqual(result, { id: "task-1" });
});

test("Magi-2 参考视频请求只发送渠道支持的字段", async () => {
    const result = await main({ ...input, model: "magi-2", images: [], utils: {
        toNvwaUrl: async () => "https://cdn.example/clip-15s.mp4",
        http: { post: async (path: string, body: unknown) => {
            assert.equal(path, "/videos/url");
            assert.deepEqual(body, {
                model: "magi-2", content: [
                    { type: "text", text: "fixture" },
                    { type: "video_url", video_url: { url: "https://cdn.example/clip-15s.mp4" }, role: "reference_video" },
                ], duration: 15, ratio: "16:9", resolution: "720p", generate_audio: true,
            });
            return { id: "magi-1" };
        } },
    } });
    assert.deepEqual(result, { id: "magi-1" });
});

test("恢复已有任务只查询状态，成功时下载二进制成片", async () => {
    const bytes = new Blob(["video"], { type: "video/mp4" });
    const paths: string[] = [];
    const states = ["unknown", "queued", "in_progress", "succeeded", "expired"];
    const query = () => main({ ...input, taskId: "task:1", utils: { http: {
        get: async (path: string, options?: { responseType?: string }) => {
            paths.push(path);
            if (path.endsWith("/content")) {
                assert.equal(options?.responseType, "blob");
                return bytes;
            }
            return { status: states.shift(), message: "fixture" };
        },
    } } });
    for (let i = 0; i < 3; i++) assert.deepEqual(await query(), { status: "pending" });
    assert.deepEqual(await query(), { status: "completed", result: bytes });
    assert.deepEqual(await query(), { status: "failed", message: "fixture" });
    const path = "/videos/task%3A1";
    assert.deepEqual(paths, [path, path, path, path, path + "/content", path]);
});

test("缺少任务 ID 时报告提交结果不确定", async () => {
    await assert.rejects(main({ ...input, images: [], videos: [], utils: { http: { post: async () => ({}) } } }), /SCRIPT_VIDEO_CREATE_UNCERTAIN/);
});
