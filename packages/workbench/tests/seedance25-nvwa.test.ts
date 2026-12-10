import assert from "node:assert/strict";
import { test } from "node:test";
import type { CallScript } from "@infinite-canvas/shared/models";

const { seedance25Protocols }: { seedance25Protocols: CallScript[] } = await import(
    new URL("../../../scripts/seedance25-nvwa-protocols.mjs", import.meta.url).href
);
const model = "dreamina-seedance-2-5-260628";
const input = {
    model, prompt: "fixture", images: ["i"], videos: ["v"], audios: ["a"],
    options: { seconds: "8", ratio: "9:16", resolution: "1080p", mode: "frames", generateAudio: true },
};

for (const mode of ["edit", "extend"]) {
    const script = seedance25Protocols.find(item => item.id === "token168-nvwa-seedance25-" + mode)!;
    const main = new Function(script.source + "\nreturn main;")();

    test(mode + " 通过女娲上传参考素材，并提交本模式所需的确切字段", async () => {
        const uploads: string[] = [];
        const result = await main({ ...input, utils: {
            toNvwaUrl: async (source: string, kind: string) => {
                uploads.push(kind + ":" + source);
                return "https://cdn.example/" + source;
            },
            http: { post: async (path: string, body: unknown) => {
                assert.equal(path, "/videos/url");
                assert.deepEqual(body, {
                    model, content: [
                        { type: "text", text: "fixture" },
                        { type: "image_url", image_url: { url: "https://cdn.example/i" }, role: "reference_image" },
                        { type: "video_url", video_url: { url: "https://cdn.example/v" }, role: "reference_video" },
                        { type: "audio_url", audio_url: { url: "https://cdn.example/a" }, role: "reference_audio" },
                    ],
                    omni_reference_task_type: mode, ratio: "adaptive", generate_audio: true, watermark: false,
                    ...(mode === "edit" ? { duration: -1 } : { duration: 8, resolution: "1080p" }),
                });
                return { id: "test-id" };
            } },
        } });
        assert.deepEqual(uploads, ["image:i", "video:v", "audio:a"]);
        assert.deepEqual(result, { id: "test-id" });
    });

    test(mode + " 缺视频时在上传和提交之前报错", async () => {
        await assert.rejects(main({ ...input, videos: [], utils: {} }), /SCRIPT_SEEDANCE_VIDEO_REQUIRED/);
    });

    test(mode + " 使用原任务 ID 轮询并取回成片", async () => {
        const result = new Blob(["movie"], { type: "video/mp4" });
        const calls: string[] = [];
        const poll = () => main({ taskId: "task:1", utils: { http: {
            get: async (path: string, options?: { responseType?: string }) => {
                calls.push(path);
                if (path.endsWith("/content")) {
                    assert.equal(options?.responseType, "blob");
                    return result;
                }
                return { status: calls.length === 1 ? "unknown" : "completed" };
            },
        } } });
        assert.deepEqual(await poll(), { status: "pending" });
        assert.deepEqual(await poll(), { status: "completed", result });
        assert.deepEqual(calls, ["/videos/task%3A1", "/videos/task%3A1", "/videos/task%3A1/content"]);
    });
    if (mode === "extend") {
        test("延长时长无效时在上传前报错", async () => {
            await assert.rejects(main({ ...input, options: { seconds: "0" }, utils: {} }), /SCRIPT_SEEDANCE_EXTEND_DURATION/);
        });
    }
}
