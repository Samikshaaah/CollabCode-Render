# Does retrieval help CollabCode?

This is a small engineering check on synthetic examples. No room data was used. The results support retrieval of relevant sources. They do not establish that retrieval improves learning, accuracy or safety over Gemini alone.

## Calibration

Run `node Server/evaluation/calibrate.js` with the server key configured. Inspect raw scores before filtering. On the 45-note index with gemini-embedding-2 at 768 dimensions, six in-scope examples had the expected note first, with scores from 0.7616 to 0.8367. Three unrelated questions scored 0.5194 to 0.5527. Bare numerical input/output scored 0.6957 despite a lack of context. The app asks for more context when a mismatch has no task, error or recognized loop cue.

The initial sum example missed the right note in the top three. Adding a loop-boundary cue for recognized loops without an execution error moved KB002 to rank one on this example. This heuristic can overemphasize boundaries for unrelated loop bugs. We use a provisional minimum of 0.65, retain candidates within 0.07 of the best score, and cap at three. These values are tied to the model and corpus. Recalibrate after either changes.

## Five separate paired examples

Run `node Server/evaluation/compare.js` to send the same five first-level exercises to gemini-3.1-flash-lite with and without retrieved notes. The direct prompt allows the model to use its own knowledge and requests no source. The retrieval prompt requires a note. Each row below represents one observed pair. The last retrieval response timed out once and was rerun with `node Server/evaluation/compare.js KB012 rag`. Results vary between runs.

| Example | Expected | Retrieved in order | Cited | Direct topic | Retrieval topic |
|---|---|---|---|---|---|
| Python matrix | KB030 | KB030 | KB030 | Shared references | Shared references |
| Java strings | KB035 | KB016, KB035 | KB035 | Identity | Identity |
| C mean | KB042 | KB042 | KB042 | Integer quotient | Integer quotient |
| C++ product | KB045 | KB045 | KB045 | Intermediate type | Intermediate type |
| Python graph | KB012 | KB012 | KB012 | Reachability | Reachability |

* Expected note first in 4/5 cases, present in 5/5, cited in 5/5.
* Manual review found the intended concept in 5/5 direct and 5/5 retrieval responses. No obvious factual error was observed. This was a single review of five hand-picked cases, with no blind grading.
* All ten raw replies explained the mechanism before asking the question. The leakage heuristic flagged one retrieval reply about changing operands and no direct replies. This illustrates how little a pattern check alone captures. The app now keeps only the final question at level one and withholds obvious fixes. The comparison prints raw replies before display checks, so it can expose this problem.
* The clear benefit here is a traceable note. Retrieval adds embedding latency and can miss useful notes. A larger unseen set, repeated trials, independent reviewers, and student outcomes would be needed for stronger claims.
