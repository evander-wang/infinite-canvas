// Token168 DashScope 原生接口。画布保存 task_id，恢复任务时只进入查询分支。
async function main({ model, prompt, images, videos, audios, options, taskId, baseUrl, utils, signal }) {
    if (taskId) {
        const state = await utils.http.get("/dashscope/tasks/" + encodeURIComponent(taskId));
        const output = state?.output;
        if (output?.task_id && output.task_id !== taskId) {
            throw new Error("MODEL_RESULT_MISSING");
        }
        if (state?.code || output?.code || ["FAILED", "CANCELED", "CANCELLED"].includes(output?.task_status)) {
            return {
                status: "failed",
                message: output?.message || state?.message || output?.code || state?.code || output.task_status,
            };
        }
        if (["PENDING", "RUNNING", "UNKNOWN"].includes(output?.task_status)) {
            return { status: "pending" };
        }
        if (output?.task_status !== "SUCCEEDED" || output.task_id !== taskId || !URL.canParse(output.video_url)) {
            throw new Error("MODEL_RESULT_MISSING");
        }
        const url = new URL(output.video_url);
        if (url.protocol !== "https:" || url.username || url.password) {
            throw new Error("MODEL_RESULT_MISSING");
        }
        // 同源网关可要求鉴权。对象存储签名链接自行授权。
        const video = url.origin === new URL(baseUrl).origin
            ? await utils.http.get(url.href, { responseType: "blob" })
            : await utils.request({ method: "get", url: url.href, responseType: "blob" });
        if (!(video instanceof Blob) || !video.size || video.type.startsWith("text/") || video.type.includes("json")) {
            throw new Error("MODEL_RESULT_MISSING");
        }
        return { status: "completed", result: video };
    }

    const media = [];
    const references = videos.length > 0 || audios.length > 0 || images.length > 2 ||
        (images.length > 0 && options.mode === "reference");
    async function visualUrl(source, kind) {
        return utils.toNvwaUrl ? utils.toNvwaUrl(source, kind) : utils.toPublicUrl(source);
    }
    for (const [index, image] of images.entries()) {
        media.push({
            type: references ? "reference_image" : index === 0 ? "first_frame" : "last_frame",
            url: await visualUrl(image, "image"),
        });
    }
    for (const video of videos) {
        media.push({ type: "reference_video", url: await visualUrl(video, "video") });
    }
    for (const audio of audios) {
        media.push({ type: "reference_audio", url: await utils.toPublicUrl(audio) });
    }
    const body = {
        model,
        input: media.length ? { prompt, media } : { prompt },
        parameters: {
            reference_task_type: references ? "reference" : "auto",
            resolution: options.resolution.toUpperCase(),
            duration: Number(options.seconds),
            ratio: media.length && !references ? "adaptive" : options.ratio,
            audio: options.generateAudio,
            watermark: options.watermark,
        },
    };
    let created;
    try {
        created = await utils.http.post("/dashscope/services/aigc/video-generation/video-synthesis", body, {
            headers: { "X-DashScope-Async": "enable" },
        });
    } catch (error) {
        const status = error.response?.status;
        if (!signal?.aborted && (!status || status === 408 || status === 409 || status >= 500)) {
            throw new Error("SCRIPT_VIDEO_CREATE_UNCERTAIN");
        }
        throw error;
    }
    const id = created?.output?.task_id;
    if (created?.code && !id) {
        throw new Error("MODEL_TASK_FAILED", { cause: { data: { message: created.message || created.code } } });
    }
    if (created?.code || typeof id !== "string" || !/^[A-Za-z0-9._:-]{1,191}$/.test(id)) {
        throw new Error("SCRIPT_VIDEO_CREATE_UNCERTAIN");
    }
    return { id };
}
