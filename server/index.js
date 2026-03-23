import express from "express";
import cors from "cors";
import multer from "multer";
import { readFile, writeFile, unlink, rm } from "fs/promises";
import { existsSync, mkdirSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { parseXls, fetchAllWaivers, injectIntoTemplate } from "./pipeline.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = resolve(__dirname, "template", "studentsV2.html");
const CLIENT_DIST = resolve(__dirname, "dist");

const app = express();
app.use(cors());
app.use(express.json());

// Serve React build
if (existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
}

const upload = multer({ dest: resolve(__dirname, "uploads") });

// --- Cleanup helpers ---

function cleanupFile(filePath) {
  unlink(filePath).catch(() => {});
}

function cleanupOnStartup() {
  for (const dir of ["uploads", "output"]) {
    const p = resolve(__dirname, dir);
    rm(p, { recursive: true, force: true })
      .then(() => mkdirSync(p, { recursive: true }))
      .catch(() => {});
  }
}
cleanupOnStartup();

// --- SSE ---

const sseClients = new Map();

function sendEvent(jobId, event, data) {
  const res = sseClients.get(jobId);
  if (res) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
}

app.get("/api/progress/:jobId", (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.write(":\n\n");
  sseClients.set(req.params.jobId, res);
  req.on("close", () => sseClients.delete(req.params.jobId));
});

// --- Generate ---

app.post("/api/generate", upload.single("xlsFile"), async (req, res) => {
  const { cookies, jobId } = req.body;

  if (!req.file) return res.status(400).json({ error: "לא הועלה קובץ" });
  if (!cookies) return res.status(400).json({ error: "לא הוזנו cookies" });
  if (!jobId) return res.status(400).json({ error: "חסר jobId" });

  res.json({ status: "started", jobId });

  runPipeline(req.file.path, cookies, jobId);
});

// --- Download (auto-deletes after sending) ---

app.get("/api/download/:jobId", (req, res) => {
  const jobId = req.params.jobId.replace(/[^a-zA-Z0-9\-]/g, "");
  const filePath = resolve(__dirname, "output", `${jobId}.html`);

  res.download(filePath, "studentsV3.html", (err) => {
    if (err && !res.headersSent) {
      res.status(404).json({ error: "הקובץ לא נמצא" });
    }
    // Auto-delete after download
    cleanupFile(filePath);
  });
});

// --- SPA fallback ---

app.get("*", (req, res) => {
  const index = resolve(CLIENT_DIST, "index.html");
  if (existsSync(index)) {
    res.sendFile(index);
  } else {
    res.status(404).send("Client not built. Run: npm run build");
  }
});

// --- Pipeline ---

async function runPipeline(xlsPath, cookies, jobId) {
  const log = (msg) => sendEvent(jobId, "log", { message: msg });
  const progress = (done, total) =>
    sendEvent(jobId, "progress", { done, total });

  try {
    log("📂 קורא קובץ סטודנטים...");
    const students = await parseXls(xlsPath);
    log(`✅ נקראו ${students.length} רשומות`);

    // Delete uploaded file immediately after parsing
    cleanupFile(xlsPath);

    const seen = new Set();
    const unique = [];
    for (const s of students) {
      const id = s["מזהה"];
      if (id && !seen.has(id)) {
        seen.add(id);
        unique.push(s);
      }
    }
    const removed = students.length - unique.length;
    log(`🔍 ${unique.length} סטודנטים ייחודיים (הוסרו ${removed} כפילויות)`);

    log("🌐 מתחיל לשלוף נתוני ויתור סודיות מ-Senzey...");
    const ids = unique.map((s) => s["מזהה"]);
    const waivers = await fetchAllWaivers(ids, cookies, (done, total, errors) => {
      if (done % 50 === 0 || done === total) {
        log(`  📡 ${done}/${total} נשלפו (${errors} שגיאות)`);
        progress(done, total);
      }
    });

    const hasWaivers = Object.values(waivers).filter((v) => v.length > 0).length;
    log(`✅ סיום שליפה: ${hasWaivers} עם אישורים, ${Object.keys(waivers).length - hasWaivers} ללא`);

    log("📄 קורא תבנית...");
    const template = await readFile(TEMPLATE_PATH, "utf-8");

    log("🔧 מזריק נתונים לתבנית...");
    const html = injectIntoTemplate(template, students, waivers);

    const outputDir = resolve(__dirname, "output");
    mkdirSync(outputDir, { recursive: true });
    const outputPath = resolve(outputDir, `${jobId}.html`);
    await writeFile(outputPath, html, "utf-8");

    // Auto-delete output after 10 minutes if not downloaded
    setTimeout(() => cleanupFile(outputPath), 10 * 60 * 1000);

    log(`🎉 הקובץ נוצר בהצלחה! ניתן להוריד.`);
    sendEvent(jobId, "done", { jobId });
  } catch (err) {
    cleanupFile(xlsPath);
    log(`❌ שגיאה: ${err.message}`);
    sendEvent(jobId, "error", { message: err.message });
  }
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
