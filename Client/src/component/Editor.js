import React, { useEffect, useRef, useState } from 'react';
import 'codemirror/mode/javascript/javascript';     // Code mirror mode for javascript
import "../App.css";
import 'codemirror/theme/dracula.css';
import 'codemirror/addon/edit/closetag';
import 'codemirror/addon/edit/closebrackets';
import "codemirror/lib/codemirror.css"; // Code mirror css
import CodeMirror from "codemirror";
import Form from 'react-bootstrap/Form';
import { IoSend } from "react-icons/io5";

import { BACKEND_URL } from "../backend";
import TestPanel from "./TestPanel";

function Editor({ socketRef, lang, roomId, onCodeChange }) {
  const editorRef = useRef(null);
  const onCodeChangeRef = useRef(onCodeChange);
  const activeRun = useRef(null);
  const invalidateTests = useRef(null);
  const [testsEnabled, setTestsEnabled] = useState(false);
  const [input, setInput] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [output, setOutput] = useState("");
  const currentSocket = socketRef.current;

  onCodeChangeRef.current = onCodeChange;

  useEffect(() => {
    setIsRunning(false);
    const textarea = document.getElementById("realTimeEditor");
    if (!textarea) return undefined;

    const editor = CodeMirror.fromTextArea(textarea, {
      mode: { name: "javascript", json: true },
      theme: "dracula",
      autoCloseTags: true,
      autoCloseBrackets: true,
      lineNumbers: true,
    });
    const handleChange = (instance, changes) => {
      invalidateTests.current?.();
      const { origin } = changes;
      const code = instance.getValue();
      onCodeChangeRef.current(code);
      if (origin !== "setValue" && socketRef.current) {
        socketRef.current.emit("code-change", { roomId, code });
      }
    };

    editorRef.current = editor;
    editor.setSize(null, "100%");
    editor.on("change", handleChange);

    return () => {
      activeRun.current?.abort();
      activeRun.current = null;
      editor.off("change", handleChange);
      editor.toTextArea();
      editorRef.current = null;
    };
  }, [roomId, socketRef]);

  const runCode = async () => {
    if (activeRun.current) return;
    const controller = new AbortController();
    activeRun.current = controller;
    const timer = setTimeout(() => controller.abort(), 35000);
    setIsRunning(true);
    setOutput("");

    try {
      if (!editorRef.current) {
        throw new Error("The code editor is not ready.");
      }

      const response = await fetch(`${BACKEND_URL}/compile`, {
        method: "POST",
        signal: controller.signal,
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code: editorRef.current.getValue(),
          input,
          lang,
        }),
      });

      const result = await response.json().catch(() => ({
        error: "The server returned an invalid response.",
      }));
      if (activeRun.current !== controller) return;
      const stdout = result?.output || "";
      const error = result?.error || result?.message;
      if (!response.ok || error) {
        const separator = stdout && !stdout.endsWith("\n") ? "\n" : "";
        setOutput(stdout + separator + (error || "Execution request failed."));
      } else {
        setOutput(stdout || "Program completed without output.");
      }
    } catch {
      if (activeRun.current !== controller) return;
      setOutput(controller.signal.aborted ? "Execution request timed out."
        : "Unable to connect to the execution server.");
    } finally {
      clearTimeout(timer);
      if (activeRun.current === controller) {
        activeRun.current = null;
        setIsRunning(false);
      }
    }
  };

useEffect(() => {
    if (!currentSocket) return;

    const handleCodeChange = ({ code }) => {
        if (editorRef.current && editorRef.current.getValue() !== code) {
            editorRef.current.setValue(code);
        }
    };

    currentSocket.on("code-change", handleCodeChange);

    return () => {
        currentSocket.off("code-change", handleCodeChange);
    };

}, [currentSocket]);


  return (
    <>
      {/* Code Section */}
      <div style={{ height: "400px" }}>
        <textarea id="realTimeEditor" spellCheck="false"></textarea>
      </div>

      {/* Output Section */}
      <div className='bg-dark' style={{ height: "auto" }}>

        <Form.Group controlId="stdin" className="mt-2">
          <Form.Label className="h4 px-2">Input</Form.Label>
          <Form.Control as="textarea" rows={2} value={input}
            onChange={(event) => setInput(event.target.value)}
            className="text-white border-0 px-4" style={{ background: "#282A36" }}
            placeholder="Optional standard input" />
        </Form.Group>
        <div className='w-full mb-2 px-2 d-flex justify-content-between mt-2'>
          <h4 className='text-sm'>Output</h4>
          <div className='mx-3 text-success' style={{ cursor: "pointer" }}>
            <button type="button" id="runCode" className='btn btn-primary' data-toggle="tooltip" data-placement="top" title={isRunning ? "Running code" : "Run Code"} onClick={runCode} disabled={isRunning} aria-busy={isRunning}>
              <IoSend size={"25px"} />
            </button>
          </div>
        </div>

        <Form.Group className="mb-3 text-white">
          <Form.Control as="textarea" id="Output" className='text-warning rounded-top-4 px-4 py-3' rows={7} style={{ border: "none", outline: "none", resize: "none", background: "#282A36", paddingLeft:"5px", fontSize:"20px" }} placeholder="Your output here ..." value={isRunning ? "Running..." : output} disabled />
        </Form.Group>


        <details className="text-light px-3 pb-3" onToggle={event => {
          if (event.currentTarget.open) setTestsEnabled(true);
        }}>
          <summary>Test cases &amp; AI hints</summary>
          {testsEnabled && <TestPanel key={JSON.stringify([roomId, lang])}
            roomId={roomId} socket={currentSocket} lang={lang} editorRef={editorRef} invalidateTests={invalidateTests} />}
        </details>
        <style>
          {` 
                    ::placeholder { 
                        color: #198754 !important; 
                        font-size: 19px;
                    }`

                    
          }
        </style>
      </div>
    </>
  )
}


export default Editor
