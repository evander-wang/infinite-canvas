// Token168 URL 模式。单独选用的 Seedance 2.5 脚本通过第二个参数指定编辑或延长。
async function main({ model, prompt, images, videos, audios, taskId, options, utils }, taskType) {
    if (taskId) {
        const path = "/videos/" + encodeURIComponent(taskId);
        const state = await utils.http.get(path);
        const status = String(state.status ?? state.output?.task_status ?? "").toLowerCase();
        if (["failed", "cancelled", "canceled", "expired"].includes(status)) {
            return { status: "failed", message: state.error?.message || state.message || "Token168 视频任务失败" };
        }
        if (["completed", "succeeded", "success"].includes(status)) {
            const video = await utils.http.get(path + "/content", { responseType: "blob" });
            return { status: "completed", result: video };
        }
        return { status: "pending" };
    }

    if (taskType && !videos.length) throw new Error("SCRIPT_SEEDANCE_VIDEO_REQUIRED");
    if (!taskType && audios.length) throw new Error("SCRIPT_VIDEO_REFERENCES_UNSUPPORTED");
    const duration = taskType === "edit" ? -1 : Number(options.seconds);
    if (taskType === "extend" && duration !== -1 && !(Number.isInteger(duration) && duration >= 4 && duration <= 30)) {
        throw new Error("SCRIPT_SEEDANCE_EXTEND_DURATION");
    }
    if ((images.length || videos.length) && !utils.toNvwaUrl) throw new Error("SCRIPT_NVWA_UNAVAILABLE");
    const referenceMode = options.mode === "reference" || videos.length > 0;
    const content = [{ type: "text", text: prompt }];
    for (const [index, image] of images.entries()) {
        const url = await utils.toNvwaUrl(image, "image");
        const role = referenceMode ? "reference_image" : index === 0 ? "first_frame" : "last_frame";
        content.push({ type: "image_url", image_url: { url }, role });
    }
    for (const video of videos) {
        const url = await utils.toNvwaUrl(video, "video");
        content.push({ type: "video_url", video_url: { url }, role: "reference_video" });
    }

    for (const audio of audios) {
        const url = await utils.toNvwaUrl(audio, "audio");
        content.push({ type: "audio_url", audio_url: { url }, role: "reference_audio" });
    }

    let created;
    try {
        const body = {
            model, content, duration,
            ratio: taskType ? "adaptive" : options.ratio, generate_audio: options.generateAudio,
        };
        if (taskType) body.omni_reference_task_type = taskType;
        if (taskType !== "edit") body.resolution = options.resolution;
        if (model !== "magi-2") body.watermark = false;
        created = await utils.http.post("/videos/url", body);
    } catch (error) {
        const status = error.response?.status;
        const detail = error.response?.data?.error;
        const classified = ["url_video_disabled", "invalid_channel", "task_persist_failed", "material_preflight_failed"];
        if (classified.includes(detail?.code) || classified.includes(detail?.type)) throw error;
        if (!status || status === 408 || status === 409 || status >= 500) throw new Error("SCRIPT_VIDEO_CREATE_UNCERTAIN");
        throw error;
    }
    const id = [created?.id, created?.task_id, created?.output?.task_id].find(
        value => typeof value === "string" && /^[A-Za-z0-9._:-]{1,191}$/.test(value),
    );
    if (!id) throw new Error("SCRIPT_VIDEO_CREATE_UNCERTAIN");
    return { id };
}
