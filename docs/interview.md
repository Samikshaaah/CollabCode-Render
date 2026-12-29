# CollabCode interview walkthrough

## Explain the project in 30 seconds

Two students can edit the same program, talk through it and run examples together. When one example fails, the room can request three increasingly specific hints. The backend searches curated debugging notes and asks Gemini to explain the current failure. A teammate can resume the same attempt after refreshing. Passing the supplied cases clears the attempt.

## Design questions

1. **Why retrieve notes if Gemini knows programming?** A note gives the learner a reference and the team a source it can inspect and change independently. Both approaches found the intended topic in our five examples. I would avoid claiming higher accuracy.
2. **How does retrieval work?** Each note is one chunk with a 768-value embedding. Filter by language, embed the query once, rank by cosine similarity and discard weak matches. The generator receives text and IDs. The server verifies the selected ID.
3. **Why a JSON index?** Scoring N notes of dimension D takes O(ND), then sorting costs O(N log N). At 45 notes a local scan is simple. Measure latency and memory before introducing a vector service.
4. **Why use MongoDB for progress?** One document per room has a unique key, tested snapshot, retrieved notes, hints and expiry. A TTL index eventually removes expired data. The application checks expiry immediately.
5. **What prevents duplicate hints?** An atomic update checks the session, hint count and lease availability. A matching lock ID is required to save. A concurrent caller gets a conflict or a cached hint. A crashed worker's lease expires. External calls cannot be guaranteed exactly once across crashes.
6. **What if the bug changes?** Compare language, task, first failing case, expected and actual output, status and normalized diagnostics. A different signature restarts hints. Two bugs can share symptoms, so a manual restart is available.
7. **Why use both HTTP and sockets?** HTTP checks JWT and room membership and returns the authoritative state. Socket.IO notifies peers to fetch changes. Rejoining can recover the active attempt even after a missed event.
8. **How do failures behave?** Judge0 submits once and retries transient reads. Gemini retries a temporary rejection once within the deadline. A partial run cannot replace the completed attempt. Withheld answers do not advance hints.
9. **How would you scale it?** Measure request volume, provider limits and active sockets. Multiple instances would need shared socket coordination and distributed rate limits. Whole-text edits can conflict. A CRDT would address concurrent edits separately.
10. **What should the demo show?** Use two accounts. Take Hint 1, ask a teammate for Hint 2, refresh, rerun with a different exception and then pass. Explain that passing three examples does not prove correctness and only the tested snapshot is retained.
