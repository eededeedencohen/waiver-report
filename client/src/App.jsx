import { useState, useRef, useEffect } from "react";
import "./App.css";

const API = import.meta.env.DEV ? "http://localhost:3001/api" : "/api";

function App() {
  const [file, setFile] = useState(null);
  const [cookies, setCookies] = useState("");
  const [logs, setLogs] = useState([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [status, setStatus] = useState("idle");
  const [jobId, setJobId] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const logEndRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  const addLog = (msg) => {
    const ts = new Date().toLocaleTimeString("he-IL");
    setLogs((prev) => [...prev, { ts, msg }]);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile) setFile(droppedFile);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file || !cookies.trim()) return;

    const id = crypto.randomUUID();
    setJobId(id);
    setLogs([]);
    setProgress({ done: 0, total: 0 });
    setStatus("running");

    const evtSource = new EventSource(`${API}/progress/${id}`);
    evtSource.addEventListener("log", (e) => {
      const { message } = JSON.parse(e.data);
      addLog(message);
    });
    evtSource.addEventListener("progress", (e) => {
      const { done, total } = JSON.parse(e.data);
      setProgress({ done, total });
    });
    evtSource.addEventListener("done", (e) => {
      const data = JSON.parse(e.data);
      setJobId(data.jobId);
      setStatus("done");
      evtSource.close();
    });
    evtSource.addEventListener("error", () => {
      setStatus("error");
      evtSource.close();
    });

    await new Promise((r) => setTimeout(r, 300));

    const formData = new FormData();
    formData.append("xlsFile", file);
    formData.append("cookies", cookies);
    formData.append("jobId", id);

    try {
      const res = await fetch(`${API}/generate`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json();
        addLog(`${err.error}`);
        setStatus("error");
        evtSource.close();
      }
    } catch (err) {
      addLog(`שגיאת חיבור: ${err.message}`);
      setStatus("error");
      evtSource.close();
    }
  };

  const pct =
    progress.total > 0
      ? Math.round((progress.done / progress.total) * 100)
      : 0;

  return (
    <div className="app">
      {/* Animated background orbs */}
      <div className="bg-orbs">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="orb orb-3" />
      </div>

      <div className="glass-container">
        {/* Header */}
        <header className="app-header">
          <div className="logo-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <path d="M9 15l2 2 4-4" />
            </svg>
          </div>
          <h1>מחולל דוח ויתור סודיות</h1>
          <p className="subtitle">
            העלה קובץ סטודנטים והזן cookies כדי לייצר דוח HTML עדכני
          </p>
        </header>

        {/* Form */}
        <form onSubmit={handleSubmit} className="form-section">
          {/* File drop zone */}
          <div
            className={`drop-zone ${dragOver ? "drag-over" : ""} ${file ? "has-file" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xls,.xlsx"
              onChange={(e) => setFile(e.target.files[0])}
              hidden
            />
            {file ? (
              <div className="file-selected">
                <div className="file-icon-badge">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                  </svg>
                </div>
                <span className="file-name">{file.name}</span>
                <span className="file-size">
                  {(file.size / 1024).toFixed(0)} KB
                </span>
              </div>
            ) : (
              <div className="drop-prompt">
                <div className="upload-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                </div>
                <p>גרור קובץ XLS לכאן</p>
                <span>או לחץ לבחירה</span>
              </div>
            )}
          </div>

          {/* Cookies input */}
          <div className="field">
            <label htmlFor="cookies">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="field-icon">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              Cookies
            </label>
            <input
              id="cookies"
              type="text"
              className="text-input"
              placeholder="SENZEY1417_USERLANG=he; PHPSESSID=..."
              value={cookies}
              onChange={(e) => setCookies(e.target.value)}
            />
          </div>

          {/* Submit button */}
          <button
            type="submit"
            className={`btn-primary ${status === "running" ? "is-loading" : ""}`}
            disabled={status === "running" || !file || !cookies.trim()}
          >
            {status === "running" ? (
              <>
                <span className="spinner" />
                מעבד...
              </>
            ) : (
              <>
                <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
                  <polygon points="5,3 19,12 5,21" />
                </svg>
                הפעל
              </>
            )}
          </button>
        </form>

        {/* Progress */}
        {status !== "idle" && (
          <div className="progress-section fade-in">
            <div className="progress-header">
              <span className="progress-label">התקדמות</span>
              {progress.total > 0 && (
                <span className="progress-pct">{pct}%</span>
              )}
            </div>
            <div className="progress-track">
              <div
                className={`progress-fill ${status === "done" ? "completed" : ""}`}
                style={{ width: `${pct}%` }}
              />
              {status === "running" && <div className="progress-shimmer" />}
            </div>
            {progress.total > 0 && (
              <span className="progress-detail">
                {progress.done} / {progress.total} סטודנטים
              </span>
            )}
          </div>
        )}

        {/* Log */}
        {logs.length > 0 && (
          <div className="log-card fade-in">
            <div className="log-header">
              <div className="terminal-dots">
                <span className="dot red" />
                <span className="dot yellow" />
                <span className="dot green" />
              </div>
              <h3>Terminal</h3>
            </div>
            <div className="log-area">
              {logs.map((l, i) => (
                <div key={i} className="log-line slide-in" style={{ animationDelay: `${i * 0.03}s` }}>
                  <span className="log-ts">{l.ts}</span>
                  <span className="log-msg">{l.msg}</span>
                </div>
              ))}
              <div ref={logEndRef} />
            </div>
          </div>
        )}

        {/* Done */}
        {status === "done" && jobId && (
          <div className="done-card fade-in-up">
            <div className="success-check">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
            <h3>הדוח נוצר בהצלחה!</h3>
            <p>הקובץ מוכן להורדה</p>
            <a
              href={`${API}/download/${jobId}`}
              className="btn-download"
              download
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              הורד studentsV3.html
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
