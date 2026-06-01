import fs from "node:fs/promises";
import path from "node:path";
import { SpreadsheetFile, Workbook } from "@oai/artifact-tool";

const ROOT = process.cwd();
const NOTES_FILE = path.resolve(process.env.XHS_NOTES_FILE || "available_notes.json");
const STATE_FILE = path.resolve(process.env.PIPELINE_STATE || "pipeline_state.json");
const OUTPUT_DIR = path.resolve(process.env.OUTPUT_DIR || "outputs/xhs_transcripts");
const OUTPUT_NAME = process.env.OUTPUT_NAME || "小红书视频转写工作表.xlsx";
const DISPLAY_NAME = process.env.XHS_DISPLAY_NAME || "指定用户";
const ACCOUNT_ID = process.env.XHS_ACCOUNT_ID || "";
const USER_ID = process.env.XHS_USER_ID || "";

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

async function transcriptText(item) {
  if (!item?.transcriptFile) return "";
  try {
    const data = JSON.parse(await fs.readFile(item.transcriptFile, "utf8"));
    return data.text || "（未识别到可转写语音）";
  } catch {
    return "";
  }
}

const notes = (await readJson(NOTES_FILE, [])).filter((row) => row["类型"] === "video");
const pipeline = await readJson(STATE_FILE, { completed: {}, failed: {} });

const workbook = Workbook.create();
const summary = workbook.worksheets.add("说明");
const index = workbook.worksheets.add("视频索引");

summary.getRange("A1:D1").values = [["小红书视频转写任务状态", "", "", ""]];
summary.getRange("A3:B9").values = [
  ["账号昵称", DISPLAY_NAME],
  ["小红书号", ACCOUNT_ID],
  ["内部用户ID", USER_ID],
  ["视频数", notes.length],
  ["已完成", Object.keys(pipeline.completed || {}).length],
  ["失败待重试", Object.keys(pipeline.failed || {}).length],
  ["生成时间", new Date().toISOString()],
];
summary.getRange("A11:D13").values = [
  ["说明", "", "", ""],
  ["1", "转写文本来自本地 faster-whisper，可能需要人工校对专有名词。", "", ""],
  ["2", "视频文件仅临时下载，成功转写后应立即删除。", "", ""],
];
summary.getRange("A1:D1").merge();
summary.getRange("A1:D1").format = { bold: true, fontSize: 16, horizontalAlignment: "center" };
summary.getRange("A3:A9").format = { bold: true, fill: { color: "#F2F4F7" } };
summary.getRange("A:D").columnWidthPx = 180;
summary.getRange("B:B").columnWidthPx = 520;

const headers = ["序号", "作品标题", "点赞数", "置顶", "封面链接", "noteId", "xsecToken", "详情抓取状态", "视频文件状态", "转写文本", "备注"];
const rows = [];
for (const [idx, row] of notes.entries()) {
  const title = row["标题"] || "";
  const key = title.trim();
  const completed = pipeline.completed?.[title] || pipeline.completed?.[key];
  const failed = pipeline.failed?.[title] || pipeline.failed?.[key];
  rows.push([
    idx + 1,
    title,
    row["点赞"] || "",
    row["置顶"] ? "是" : "否",
    row["封面"] || "",
    row.noteId || "",
    row.xsecToken || "",
    completed ? "已抓取" : failed ? `失败：${failed.reason}` : "待抓取",
    completed?.mediaDeleted ? "已下载并删除" : "待下载",
    await transcriptText(completed),
    completed ? `完成时间：${completed.at}` : failed ? `失败时间：${failed.at}` : "",
  ]);
}

index.getRange("A1:K1").values = [headers];
if (rows.length > 0) index.getRange(`A2:K${rows.length + 1}`).values = rows;
index.getRange("A1:K1").format = { bold: true, fill: { color: "#E7F0FF" }, horizontalAlignment: "center" };
index.getRange(`A1:K${Math.max(rows.length + 1, 2)}`).format = { wrapText: true, verticalAlignment: "top" };
index.getRange("A:A").columnWidthPx = 58;
index.getRange("B:B").columnWidthPx = 280;
index.getRange("C:D").columnWidthPx = 80;
index.getRange("E:E").columnWidthPx = 360;
index.getRange("F:F").columnWidthPx = 160;
index.getRange("G:G").columnWidthPx = 240;
index.getRange("H:I").columnWidthPx = 160;
index.getRange("J:J").columnWidthPx = 520;
index.getRange("K:K").columnWidthPx = 220;

await fs.mkdir(OUTPUT_DIR, { recursive: true });
const output = await SpreadsheetFile.exportXlsx(workbook);
await output.save(path.join(OUTPUT_DIR, OUTPUT_NAME));
