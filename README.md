# CollabCode

CollabCode uses React and CodeMirror, Express, MongoDB Atlas, Socket.IO and Judge0 CE. Express serves the React production build and handles authenticated requests on the same origin. Use Node.js 24 and npm from the directory containing both Client and Server.

## Collaborative debugging

Open **Test cases & AI hints** inside a room. Enter a short task and up to three input/expected-output pairs. Confirm permission to share and run them. For example, try Python with `a=[10,20,30]` followed by `print(a[3])`, no input and expected output `30`. Ask for a hint, then have a teammate open the same language and request the next hint. Rerun after edits. A matching first failure keeps progress, a different failure resets it, and a passing run clears the attempt. Use **Rerun and restart hints** if two different mistakes look identical.

**Privacy.** Use non-sensitive examples. Judge0 receives code and input. A failed shared run stores the tested source, task, cases, results and hints for current and future room members. Anyone who can join using the room ID can read the active attempt. Each new failed run or generated hint extends access by one hour. MongoDB TTL cleanup is asynchronous. This stores a tested snapshot, not continuous editor history. Gemini receives the retrieval query and, on a match, the tested code, task, first failure excerpts, previous hints and relevant notes after consent. Ordinary Run Code works without Gemini.

Set `GEMINI_API_KEY` only in `Server/.env` for AI hints. The repository includes a 45-note index. After changing [the notes](Server/knowledge/debuggingKnowledge.json), run `node Server/knowledge/buildEmbeddings.js`. It reuses unchanged vectors and publishes the index only when the build succeeds. Provider quotas apply.

### Architecture

```mermaid
flowchart TD
  A[React and CodeMirror] <-->|Edits and room notifications| B[Socket.IO]
  A -->|Cookie and consent| C[Express and room authorization]
  C -->|Test examples| D[Judge0 CE]
  D --> E[First failure and signature]
  E --> F[(MongoDB active room attempt)]
  C -->|Next hint with lease| F
  F -->|Task and failure query| G[Gemini embedding]
  G --> H[Language filter and cosine ranking]
  I[45 local notes and vectors] --> H
  H -->|Up to three notes| J[Gemini tutor]
  J --> K[Check source, length and leakage]
  K --> F
  F -->|Notify after commit| B
  B -->|Client refetches authorized state| C
```

| Authenticated route | Behaviour |
| --- | --- |
| GET `/api/debug/:roomId` | Get the active attempt or null. Reading does not extend expiry. |
| POST `/api/debug/:roomId/tests/run` | Send code, lang, problem, cases and share=true. Include previousSessionId and seen for reruns. |
| POST `/api/debug/:roomId/hints/next` | Send sessionId, seen and consent=true. Repeated positions reuse stored hints. |

Shared and legacy test routes allow six test requests and ten hint requests per user per minute, with separate process-wide ceilings of 30 requests per operation per minute. These are fixed windows, not provider quota guarantees. A conflict returns 409. Refresh room hints and retry if needed. On an interrupted test run the caller sees completed cases and the last complete attempt stays active. AI timeouts, rejected solutions, quota errors and missing evidence do not consume a hint level.

See the [measured comparison](docs/evaluation.md) and [interview walkthrough](docs/interview.md).

## Local setup

1. Install dependencies with `npm --prefix Server ci` and `npm --prefix Client ci --include=dev`.
2. If Server/.env does not exist, copy [Server/.env.example](Server/.env.example) to Server/.env. Otherwise add the missing entries and keep existing values.
3. Set `MONGO_URI` to the Atlas connection string with database credentials. Allow your development IP in Atlas. Set `JWT_SECRET` to a private random value, for example generated with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Use `JWT_EXPIRES_IN=1d`, `PORT=5000` and `CLIENT_URL=http://localhost:3000`.
4. Set `JUDGE0_BASE_URL=https://ce.judge0.com` in Server/.env. Leave `JUDGE0_API_KEY` unset. Restart Express after changing the environment.
5. Run `npm --prefix Server start` and `npm --prefix Client start` in separate terminals. Open http://localhost:3000. For a different development server address, set `REACT_APP_BACKEND_URL` in Client/.env. Production always uses the current origin.
6. Register or log in, create and join a room, choose a language, enter code and optional standard input, then click Run. For Java use `public class Main`.

The public Judge0 CE endpoint works without credentials in development and production. It can be slow, rate-limited or unavailable. Source code and input leave your server. Use only non-sensitive examples. CollabCode still requires a signed-in user to run code.

For a different provider, set a trusted HTTPS base URL and `JUDGE0_API_KEY` on the server. RapidAPI hosts use RapidAPI headers. Private instances use X-Auth-Token. The public endpoint ignores any leftover key. Never put secrets in React variables or commit .env files.

## Execution

Authenticated `POST /compile` accepts JSON such as `{"lang":"Python","code":"print(input())","input":"hello"}`. The JSON body limit is 100 KB. The [Judge0 CE language list](https://ce.judge0.com/languages) maps C to 50, Cpp to 54, Java to 62 and Python to 71.

Express sends one Base64-encoded asynchronous submission and polls the returned token while queued or processing. Each run requests 2 CPU seconds and 5 wall seconds. The server allows 30 seconds overall, at most 20 polls and up to two retries on transient result reads. A submission timeout can leave a remote job running. The browser stops waiting after 35 seconds.

The result contains the numeric Judge0 status, output and an error for failed runs. [Judge0 CE statuses](https://ce.judge0.com/statuses) have no distinct memory-limit code. The server recognizes explicit memory diagnostics and retains other runtime errors. Wrong Answer is handled if returned. The editor supplies no expected output for grading.

## Verification

Build the frontend before running the server tests. The production routing test uses the built files.

```sh
npm --prefix Client run build
npm --prefix Client test -- --watchAll=false --runInBand
npm --prefix Server test
```

For the optional isolated MongoDB suite, install `mongodb-memory-server-core@10` into a temporary npm prefix outside the project. Set `NODE_PATH` to its node_modules directory. The runner downloads a MongoDB binary on first use and creates a temporary database. With both client and server dependencies installed, run these commands from Server in separate shells. The last two use the configured external APIs and consume quota.

```sh
ROOM_HINTS_MONGO=1 node --test test/roomHints.test.js
LIVE_ROOM=1 node --test test/roomLive.test.js
LIVE_DEBUGGING=1 node --test test/debuggingLive.test.js
```

On PowerShell set the flag with e.g. `$env:LIVE_ROOM='1'` before the corresponding node command. For a manual check, open two signed-in browser profiles, join the same room and language, generate a hint, refresh the other profile and compare the history. Edit the code and verify that the old results stay separate until rerun.

The offline server tests use database and Judge0 test doubles with real HTTP and Socket.IO connections. The optional live suite sends 14 generated programs through Express and consumes provider quota. From Server with the provider configured in .env, run `LIVE_JUDGE0=1 node --test test/live.test.js` in Bash or `$env:LIVE_JUDGE0='1'; node --test test/live.test.js; Remove-Item Env:LIVE_JUDGE0` in PowerShell.

## Deploy as one Render Web Service

For a future release with AI hints, set the secret `GEMINI_API_KEY` in the service environment as well. Keep secrets out of the Blueprint and client build.

For the [Blueprint](https://render.com/docs/blueprint-spec) option, select **New → Blueprint** and connect the repository. Review [render.yaml](render.yaml), enter only the Atlas URI when prompted, then apply. The Blueprint selects a free web service, generates a production JWT secret and uses Render's assigned URL for the client origin. Complete steps 5 and 6 below. Set CLIENT_URL explicitly if using a custom domain.

For manual setup, follow these steps.

1. Push this directory to a private Git repository with both folders and both lockfiles. Check that .env, node_modules, Server/temp and Client/build are excluded.
2. In [Render Web Services](https://render.com/docs/web-services), choose **New → Web Service**, connect the repository, select Node and leave Root Directory empty. Use a single instance for the in-memory Socket.IO rooms.
3. Set Build Command to `npm --prefix Server ci && npm --prefix Client ci --include=dev && npm --prefix Client run build`. Set Start Command to `npm --prefix Server start`. Use `/` as the health check path.
4. Add environment variables in the Render dashboard. Use `NODE_VERSION=24.14.1`, `NODE_ENV=production`, `JWT_EXPIRES_IN=1d`, production `MONGO_URI`, a new `JWT_SECRET` and `JUDGE0_BASE_URL=https://ce.judge0.com`. For an existing service, replace the old RapidAPI URL, remove `JUDGE0_API_KEY` and redeploy. Set `CLIENT_URL` to the exact public HTTPS origin without a trailing slash. Confirm it once Render assigns the URL. Let Render supply PORT. No frontend environment variables are required.
5. Allow the service's [outbound IP ranges](https://render.com/docs/outbound-ip-addresses) in Atlas Network Access. Redeploy after configuration changes. The server connects to MongoDB before listening.
6. Open the HTTPS URL, sign in from two browser sessions, join one room, verify edits in both directions, reload the editor URL and run a program with input. Confirm logout blocks protected requests. Verify provider usage and quota before inviting users.
