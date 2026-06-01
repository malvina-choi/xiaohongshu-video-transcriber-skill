import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const puppeteer = require("puppeteer-core");

const ROOT = process.cwd();
const USER_ID = process.env.XHS_USER_ID || "";
const PROFILE_URL = process.env.XHS_PROFILE_URL || `https://www.xiaohongshu.com/user/profile/${USER_ID}`;
const CHROME = process.env.CHROME_EXECUTABLE || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PYTHON = process.env.PYTHON_BIN || "python3";
const USER_DATA_DIR = path.resolve(process.env.CHROME_USER_DATA_DIR || "chrome-xhs-session");
const TEMP_DIR = path.resolve(process.env.TMP_MEDIA_DIR || "tmp_media");
const OUT_DIR = path.resolve(process.env.TRANSCRIPT_DIR || "transcripts");
const STATE_FILE = path.resolve(process.env.PIPELINE_STATE || "pipeline_state.json");
const MAX_ITEMS = Number(process.env.MAX_ITEMS || "0");
const RETRY_FAILED = process.env.RETRY_FAILED === "1";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2));
}

function sanitizeName(input) {
  return String(input || "")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: "inherit",
      env: { ...process.env, WHISPER_MODEL: process.env.WHISPER_MODEL || "base" },
    });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
  });
}

async function downloadWithPage(page, url, target) {
  const cookies = await page.cookies(url);
  const cookieHeader = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
  const response = await fetch(url, {
    headers: {
      "user-agent": await page.evaluate(() => navigator.userAgent),
      referer: "https://www.xiaohongshu.com/",
      cookie: cookieHeader,
      range: "bytes=0-",
    },
  });
  if (!response.ok && response.status !== 206) {
    throw new Error(`download failed ${response.status} ${response.statusText}`);
  }
  await fs.writeFile(target, Buffer.from(await response.arrayBuffer()));
}

async function waitUntilUsableProfile(page) {
  for (;;) {
    const bodyText = await page.evaluate(() => document.body?.innerText || "").catch(() => "");
    if (page.url().includes("/user/profile/") && bodyText.length > 100) return;
    console.log("请在打开的 Chrome 中完成登录/安全验证，并回到目标用户主页。");
    await sleep(5000);
  }
}

async function collectCards(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("section.note-item"))
      .map((el) => {
        const title =
          el.querySelector(".title span")?.textContent?.trim() ||
          el.querySelector(".title")?.textContent?.trim() ||
          "";
        const like = el.querySelector(".like-wrapper .count")?.textContent?.trim() || "";
        return { title, like, hasPlay: !!el.querySelector(".play-icon") };
      })
      .filter((card) => card.title && card.hasPlay)
  );
}

async function openCard(page, title) {
  await page.evaluate((targetTitle) => {
    const cards = Array.from(document.querySelectorAll("section.note-item"));
    const el = cards.find((item) => {
      const text =
        item.querySelector(".title span")?.textContent?.trim() ||
        item.querySelector(".title")?.textContent?.trim() ||
        "";
      return text === targetTitle;
    });
    if (!el) throw new Error(`card not found: ${targetTitle}`);
    el.scrollIntoView({ block: "center", inline: "center" });
  }, title);
  await sleep(800);
  await page.evaluate((targetTitle) => {
    const cards = Array.from(document.querySelectorAll("section.note-item"));
    const el = cards.find((item) => {
      const text =
        item.querySelector(".title span")?.textContent?.trim() ||
        item.querySelector(".title")?.textContent?.trim() ||
        "";
      return text === targetTitle;
    });
    (el?.querySelector("a.cover") || el)?.click();
  }, title);
  await sleep(4500);
}

async function closeDetail(page) {
  await page.keyboard.press("Escape").catch(() => {});
  await sleep(1000);
}

async function findMediaUrl(page, seenMediaUrls) {
  const direct = await page
    .evaluate(() =>
      Array.from(document.querySelectorAll("video"))
        .map((video) => video.currentSrc || video.src)
        .filter(Boolean)
    )
    .catch(() => []);
  const directUrl = direct.find((url) => !url.startsWith("blob:") && /^https?:\/\//.test(url));
  if (directUrl) return directUrl;

  return (
    Array.from(seenMediaUrls)
      .filter((url) => {
        const lower = url.toLowerCase();
        return /^https?:\/\//.test(url) && (lower.includes(".mp4") || lower.includes("sns-video") || lower.includes("video") || lower.includes("stream"));
      })
      .at(-1) || null
  );
}

async function waitForMediaUrl(page, seenMediaUrls, timeoutMs = 18000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const mediaUrl = await findMediaUrl(page, seenMediaUrls);
    if (mediaUrl) return mediaUrl;
    await page
      .evaluate(() => {
        const video = document.querySelector("video");
        if (video) {
          video.muted = true;
          video.play?.().catch(() => {});
        }
        document.querySelector('[class*="play"]')?.click?.();
      })
      .catch(() => {});
    await sleep(1200);
  }
  return null;
}

async function main() {
  if (!PROFILE_URL || PROFILE_URL.endsWith("/profile/")) {
    throw new Error("Set XHS_PROFILE_URL or XHS_USER_ID.");
  }

  await fs.mkdir(TEMP_DIR, { recursive: true });
  await fs.mkdir(OUT_DIR, { recursive: true });
  const state = await readJson(STATE_FILE, { completed: {}, failed: {} });

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: false,
    userDataDir: USER_DATA_DIR,
    defaultViewport: null,
    args: ["--no-sandbox", "--disable-blink-features=AutomationControlled", "--window-size=1280,1100"],
  });
  const page = await browser.newPage();
  const seenMediaUrls = new Set();
  page.on("response", (response) => {
    const url = response.url();
    const lower = url.toLowerCase();
    if (response.request().resourceType() === "media" || lower.includes(".mp4") || lower.includes("sns-video") || lower.includes("stream")) {
      seenMediaUrls.add(url);
    }
  });

  await page.goto(PROFILE_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
  await waitUntilUsableProfile(page);
  await sleep(5000);

  let processedThisRun = 0;
  for (let scrollRound = 0; scrollRound < 8; scrollRound += 1) {
    const cards = await collectCards(page);
    console.log(`当前可见视频卡片：${cards.length} 条`);

    for (const card of cards) {
      const key = card.title.trim();
      if (state.completed[key]) continue;
      if (state.failed[key] && !RETRY_FAILED) continue;

      console.log(`开始处理：${card.title}`);
      seenMediaUrls.clear();
      await openCard(page, card.title);
      const mediaUrl = await waitForMediaUrl(page, seenMediaUrls);
      if (!mediaUrl) {
        state.failed[key] = { reason: "no media url", at: new Date().toISOString() };
        await writeJson(STATE_FILE, state);
        await closeDetail(page);
        continue;
      }

      const base = `${String(Object.keys(state.completed).length + 1).padStart(3, "0")}_${sanitizeName(card.title)}`;
      const mediaFile = path.join(TEMP_DIR, `${base}.mp4`);
      const transcriptFile = path.join(OUT_DIR, `${base}.json`);

      try {
        await downloadWithPage(page, mediaUrl, mediaFile);
        console.log("已下载，开始转写");
        await run(PYTHON, [path.join(path.dirname(new URL(import.meta.url).pathname), "transcribe_one.py"), mediaFile, transcriptFile]);
        await fs.rm(mediaFile, { force: true });
        state.completed[key] = { title: card.title, like: card.like, transcriptFile, mediaDeleted: true, at: new Date().toISOString() };
        delete state.failed[key];
        await writeJson(STATE_FILE, state);
        processedThisRun += 1;
        console.log(`完成并删除视频：${card.title}`);
      } catch (error) {
        await fs.rm(mediaFile, { force: true }).catch(() => {});
        state.failed[key] = { reason: String(error.message || error), at: new Date().toISOString() };
        await writeJson(STATE_FILE, state);
        console.log(`失败：${card.title} -> ${error.message || error}`);
      }

      await closeDetail(page);
      await sleep(2500);
      if (MAX_ITEMS > 0 && processedThisRun >= MAX_ITEMS) {
        await browser.close();
        return;
      }
    }

    await page.evaluate(() => window.scrollBy(0, Math.floor(window.innerHeight * 0.85)));
    await sleep(3500);
  }
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
