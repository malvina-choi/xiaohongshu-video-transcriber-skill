---
name: xiaohongshu-video-transcriber
description: Use when the user wants to download, transcribe, and organize videos from a specified Xiaohongshu user profile, especially when a logged-in browser and semi-automated one-video-at-a-time workflow are needed. Supports public profile indexing, visible Chrome login/security verification, per-video download, local Whisper transcription, immediate video deletion, checkpointed retries, and Excel output.
---

# Xiaohongshu Video Transcriber

Use this skill to process videos from a specified Xiaohongshu user profile into an Excel workbook. The preferred workflow is deliberately conservative: open a real Chrome window, let the user complete login or safety checks, process one video at a time, delete each temporary video after transcription, and checkpoint progress.

## Safety and platform constraints

- Do not bypass login, captcha, safety verification, paywalls, or account restrictions.
- Do not commit cookies, Chrome user data, downloaded videos, or private transcripts.
- Use the workflow only for content the user is authorized to access and process.
- Expect Xiaohongshu to rate-limit or show safety verification. Pause and let the user handle it in the visible browser.

## Quick workflow

1. Create a workspace for the run.
2. Install runtime dependencies:
   - Node package: `puppeteer-core`
   - Python package: `faster-whisper`
   - Use the bundled Codex Python/Node runtime when available.
3. Copy or run the scripts in `scripts/`:
   - `xhs_one_by_one.mjs`: visible browser + capture/download/delete loop
   - `transcribe_one.py`: local Whisper transcription
   - `build_xhs_workbook.mjs`: Excel generation from `available_notes.json`, `pipeline_state.json`, and `transcripts/`
4. Set the target profile:
   - `XHS_PROFILE_URL`: full Xiaohongshu profile URL
   - `XHS_USER_ID`: internal user id when known
   - `XHS_DISPLAY_NAME`: display name for the workbook
   - `XHS_ACCOUNT_ID`: optional Xiaohongshu account number
5. Run in batches:
   - `MAX_ITEMS=3 WHISPER_MODEL=base node scripts/xhs_one_by_one.mjs`
6. Rebuild Excel after each batch:
   - `node scripts/build_xhs_workbook.mjs`
7. Retry failures only after the normal pass:
   - `RETRY_FAILED=1 MAX_ITEMS=1 node scripts/xhs_one_by_one.mjs`

## Required local files

The scripts expect these runtime files in the current workspace:

- `available_notes.json`: video index records. Each row should contain at least `标题`, `类型`, `点赞`, `置顶`, `封面`, `noteId`, and `xsecToken`.
- `pipeline_state.json`: created automatically by the processing script.
- `transcripts/`: created automatically by the transcription script.
- `tmp_media/`: temporary video download directory, kept empty after successful runs.

If `available_notes.json` does not exist, first use the Xiaohongshu profile SSR HTML or a browser DOM scrape to build the list of target videos. Keep only the target user's videos and confirm count before processing.

## Environment variables

- `XHS_PROFILE_URL`: target profile URL.
- `XHS_USER_ID`: target user id; used to construct default profile URL if URL is omitted.
- `XHS_DISPLAY_NAME`: workbook display name.
- `XHS_ACCOUNT_ID`: workbook account id.
- `MAX_ITEMS`: number of successful videos to process in this run. `0` means no limit.
- `RETRY_FAILED`: set to `1` to retry failed rows.
- `WHISPER_MODEL`: `tiny`, `base`, `small`, etc. Use `base` for speed/quality balance on CPU.
- `PYTHON_BIN`: Python executable for transcription.
- `CHROME_EXECUTABLE`: Chrome executable path.
- `CHROME_USER_DATA_DIR`: local browser profile directory for this task.

## Operational notes

- Prefer small batches (`MAX_ITEMS=3` to `8`) so the user can intervene if verification appears.
- The browser must be visible. Headless mode often triggers safety restrictions.
- If media capture fails for a row, keep it in `failed` and continue. Retry later with `RETRY_FAILED=1`.
- If a transcript is empty but the media duration exists, mark the workbook row as "未识别到可转写语音" rather than pretending success text exists.
- After each successful transcription, delete the temporary media file before moving to the next item.

## Completion checklist

- `pipeline_state.json` shows all target rows completed or explicitly explained.
- `tmp_media/` is empty.
- Excel has one row per target video and includes transcript text or an explicit no-speech note.
- No cookies, browser sessions, videos, or private outputs are staged for GitHub.
