// 构造两个独立的画布入口。每份导出源码均包含完整的上传、创建、查询和下载逻辑。
import { readFileSync } from "node:fs";

const implementation = readFileSync(new URL("./seedance-token168-nvwa.js", import.meta.url), "utf8").trim();
export const seedance25Protocols = [
    { mode: "edit", label: "视频编辑", hint: "连接原视频，用提示词描述修改。保留原片时长和比例。" },
    { mode: "extend", label: "视频延长", hint: "连接原视频，选择输出时长，用提示词注明向前或向后延长。" },
].map(({ mode, label, hint }) => ({
    id: "token168-nvwa-seedance25-" + mode,
    name: "Seedance 2.5 · " + label,
    description: hint + "\n女娲上传 · POST /v1/videos/url",
    capability: "video",
    source: `const runToken168 = (\n${implementation}\n);\n\nasync function main(params) {\n    return runToken168(params, ${JSON.stringify(mode)});\n}\n`,
}));
