import React, { useEffect, useRef, useState } from "react";
import { BACKEND_URL } from "../backend";
import "./TestPanel.css";

const emptyCase = () => ({ input: "", expected: "" });

export default function TestPanel({ lang, editorRef, invalidateTests, roomId, socket }) {
  const [cases, setCases] = useState([emptyCase()]);
  const [problem, setProblem] = useState("");
  const [report, setReport] = useState(null);
  const [hints, setHints] = useState([]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [partial, setPartial] = useState(null);
  const [share, setShare] = useState(false);
  const [reload, setReload] = useState(0);
  const [snapshot, setSnapshot] = useState(null);
  const [syncError, setSyncError] = useState("");
  const dirty = useRef(false);
  const base = BACKEND_URL + "/api" + (roomId ? "/debug/" + encodeURIComponent(roomId) : "");
  const active = useRef(null);
  // Survives local and remote edits, but not a room/language change.
  const previous = useRef(null);

  function reset() {
    active.current?.abort();
    active.current = null;
    setBusy("");
    setReport(null);
    setConsent(false);
    setHints([]);
    setMessage("");
    setPartial(null);
    setShare(false);
  }

  function editTests() {
    dirty.current = true;
    reset();
  }

  // A socket event carries no code. Fetch the latest authorized room snapshot.
  useEffect(() => {
    if (!roomId) return;
    let pending;
    let timer;
    async function sync(event) {
      if (event?.roomId && event.roomId !== roomId) return;
      pending?.abort();
      const request = new AbortController();
      pending = request;
      try {
        const response = await fetch(base, { credentials: "include", signal: request.signal });
        const data = await response.json();
        if (request.signal.aborted) return;
        if (!response.ok) throw new Error(data.error || "Could not restore room hints.");
        setSyncError("");
        clearTimeout(timer);
        const changed = previous.current?.previousSessionId !== data?.sessionId;
        if (changed || data?.hints.length > previous.current?.seen) {
          setMessage(old => old.startsWith("The room is busy") ? "" : old);
        }
        previous.current = data ? {previousSessionId:data.sessionId, seen:data.hints.length} : null;
        setSnapshot(data);
        if (changed) {
          setConsent(false);
          setShare(false);
        }
        if (data) {
          timer = setTimeout(() => sync(), Math.max(10000, Date.parse(data.expiresAt) - Date.now() + 100));
        }
        if (data && data.lang === lang && !dirty.current) {
          setCases(data.cases);
          setProblem(data.problem);
        }
        if (!data || data.lang !== lang || dirty.current || data.code !== editorRef.current?.getValue()) {
          setReport(old => data || old?.sessionId ? null : old);
          setHints([]);
          return;
        }
        setReport(data);
        setHints(data.hints);
      } catch (error) {
        if (!request.signal.aborted) {
          setSyncError(error.message);
          setSnapshot(null);
          setReport(null);
          setHints([]);
          setConsent(false);
          setShare(false);
        }
      }
    }
    sync();
    socket?.on("room-hints-changed", sync);
    socket?.on("joined-room", sync);
    return () => {
      pending?.abort();
      clearTimeout(timer);
      socket?.off("room-hints-changed", sync);
      socket?.off("joined-room", sync);
    };
  }, [base, roomId, socket, lang, reload, editorRef]);

  useEffect(() => {
    invalidateTests.current = () => {
      reset();
      // A joining peer may receive the editor contents after the room snapshot.
      if (snapshot && snapshot.lang === lang && !dirty.current && snapshot.code === editorRef.current?.getValue()) {
        setReport(snapshot);
        setHints(snapshot.hints);
      }
    };
    return () => {
      invalidateTests.current = null;
    };
  }, [invalidateTests, snapshot, lang, editorRef]);

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  async function post(path, body, onSuccess) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const testing = path === "/tests/run";
    const timer = setTimeout(() => controller.abort(), testing ? 95000 : 40000);
    setBusy(testing ? "Running tests…" : "Preparing a hint…");
    setMessage("");
    try {
      const response = await fetch(base + path, {
        method: "POST", credentials: "include", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await response.json();
      if (!response.ok) {
        if (testing && active.current === controller) setPartial(data.partial || null);
        throw new Error(data.error || data.message || "Request failed.");
      }
      if (active.current === controller) onSuccess(data);
    } catch (error) {
      if (active.current === controller) {
        setMessage(controller.signal.aborted ? "Request timed out. Try again." : error.message);
      }
    } finally {
      clearTimeout(timer);
      if (active.current === controller) {
        active.current = null;
        setBusy("");
        if (roomId) setReload(n => n + 1);
      }
    }
  }

  function run(restart = false) {
    if (active.current) return;
    reset();
    const code = editorRef.current?.getValue();
    if (!code?.trim()) return setMessage("Write some code first.");
    const prior = previous.current;
    const attempt = prior ? { ...prior, seen: restart ? 0 : prior.seen } : {};
    const shared = roomId ? { share, restart } : {};
    post("/tests/run", { code, lang, cases, problem, ...attempt, ...shared }, data => {
      dirty.current = false;
      if (roomId) setSnapshot(data.sessionId ? data : null);
      const history = data.hints || [];
      previous.current = data.sessionId ? { previousSessionId: data.sessionId, seen: history.length } : null;
      setReport(data);
      setHints(history);
    });
  }

  function next() {
    post("/hints/next", { sessionId: report.sessionId, seen: hints.length, consent }, result => {
      if (result.hint) {
        if (roomId) return; // Read the committed history once instead of appending a broadcast twice.
        previous.current.seen = hints.length + 1;
        setHints(old => [...old, result]);
      }
      else setMessage("No matching guidance. Add a clearer task description and run tests again.");
    });
  }

  return <section className="test-panel">
    <fieldset disabled={!!busy}>
      {roomId && <>
        <strong>Shared room tests and hints</strong>
        <p>One active attempt per room. Failed runs save the tested code, task, cases, results and hints for current and future room members.
          Access expires one hour after the last failed run or new hint. Passing clears the attempt.</p>
        {syncError && <p role="alert">{syncError}</p>}
        <button type="button" className="btn btn-outline-light btn-sm mb-2"
          onClick={() => setReload(n => n + 1)}>Refresh room hints</button>
        {snapshot && !report?.sessionId && <details>
          <summary>Last tested snapshot · {snapshot.lang} · {snapshot.hints.length}/3 hints</summary>
          <p>These results belong to an earlier snapshot. Rerun after editing or match the tested code and language to resume.</p>
          <pre>{snapshot.code}</pre>
          {snapshot.lang === lang && !editorRef.current?.getValue() &&
            <button type="button" className="btn btn-outline-light btn-sm me-2" onClick={() => {
              const editor = editorRef.current;
              if (editor && !editor.getValue()) editor.replaceRange(snapshot.code, {line:0, ch:0});
            }}>Restore tested code to empty shared editor</button>}
          {snapshot.hints.map(item => <p key={item.level}>Hint {item.level} · {item.hint}</p>)}
          {snapshot.lang === lang && <button type="button" className="btn btn-outline-light btn-sm"
            onClick={() => {
              dirty.current = false;
              setProblem(snapshot.problem);
              setCases(snapshot.cases);
              setShare(false);
              setReload(n => n + 1);
            }}>Load room test cases</button>}
        </details>}
      </>}
      <label>Task description (optional)
        <input maxLength={400} value={problem} onChange={e => { editTests(); setProblem(e.target.value); }} />
      </label>
      <p>Enter up to three examples. Spaces count. One final newline is ignored.</p>
      {cases.map((row, i) => <div key={i} className="test-row">
        {["input", "expected"].map(field => <label key={field}>
          {field === "input" ? "Test input" : "Expected output"} {i + 1}
          <textarea rows={2} maxLength={1500} value={row[field]} onChange={e => {
            editTests();
            setCases(cases.map((c, j) => i === j ? { ...c, [field]: e.target.value } : c));
          }} />
        </label>)}
        {cases.length > 1 && <button type="button" className="btn btn-outline-light btn-sm"
          onClick={() => { editTests(); setCases(cases.filter((_, j) => j !== i)); }}>Remove {i + 1}</button>}
      </div>)}
      {roomId && <label><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} />
        {" "}I have permission to run this code on Judge0 and replace the shared room attempt.</label>}
      <div className="d-flex gap-2">
        <button type="button" className="btn btn-outline-light" disabled={cases.length >= 3}
          onClick={() => { editTests(); setCases([...cases, emptyCase()]); }}>Add case</button>
        <button type="button" className="btn btn-primary" disabled={!!roomId && !share} onClick={() => run()}>Run tests</button>
      </div>
      {partial && <div className="mt-3">
        <strong>Incomplete run · {partial.results.length}/{partial.total} cases checked. Room progress unchanged.</strong>
        {partial.results.map((row, i) => <pre key={i}>Case {i+1} · {row.passed ? "Passed" : "Failed"} · {row.error || row.actual}</pre>)}
      </div>}
      {report && <div className="mt-3">
        {partial && <strong>Previous completed attempt · </strong>}
        <strong>{report.passed}/{report.results.length} passed</strong>
        {report.total > report.results.length && " · Remaining cases skipped after compilation error"}
        {report.results.map((row, i) => <div key={i}>
          <b className={row.passed ? "text-info" : "text-warning"}>
            Case {i + 1} · {row.passed ? "Passed" : "Failed"}
          </b>
          <pre>{row.error || "Actual output\n" + (row.actual || "(empty)")}{row.truncated && "… (truncated)"}</pre>
        </div>)}
      </div>}
      {report?.sessionId && <div className="test-hints">
        <strong>Hints for case {report.failedCase} · {hints.length}/3</strong>
        {report.progression === "continued" && report.hints?.length > 0 && <p>Same failure detected. Earlier hints may refer to previous code.</p>}
        {report.progression === "changed" && <p>The failure or test details changed, or the match was uncertain. Starting at Hint 1.</p>}
        {report.progression === "unavailable" && <p>Previous session unavailable. Starting at Hint 1.</p>}
        {hints.map(({ level, hint, source }) => <article key={level}>
          <b>Hint {level}</b> {hint}
          <small>{source.id} · {source.title}</small>
        </article>)}
        {hints.length > 0 && <button type="button" className="btn btn-outline-light btn-sm"
          disabled={!!roomId && !share} onClick={() => run(true)}>Rerun and restart hints</button>}
        {hints.length < 3 && <>
          <label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
            {" "}I have permission to send this shared code, task and failing case to Gemini. No sensitive data.</label>
          <button type="button" className="btn btn-info mt-2" disabled={!consent} onClick={next}>
            {hints.length ? "Next hint" : "Get AI hint"}
          </button>
        </>}
      </div>}
    </fieldset>
    <div role="status">{busy || message}</div>
  </section>;
}
