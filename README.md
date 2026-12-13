# CollabCode

CollabCode uses React and CodeMirror, Express, MongoDB Atlas, Socket.IO and Judge0 CE. Express serves the React production build and handles authenticated requests on the same origin. Use Node.js 24 and npm from the directory containing both Client and Server.

## Local setup

1. Install dependencies with `npm --prefix Server ci` and `npm --prefix Client ci --include=dev`.
2. If Server/.env does not exist, copy [Server/.env.example](Server/.env.example) to Server/.env. Otherwise add the missing entries and keep existing values.
3. Set `MONGO_URI` to the Atlas connection string with database credentials. Allow your development IP in Atlas. Set `JWT_SECRET` to a private random value, for example generated with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Use `JWT_EXPIRES_IN=1d`, `PORT=5000` and `CLIENT_URL=http://localhost:3000`.
4. Subscribe to [Judge0 CE on RapidAPI](https://rapidapi.com/judge0-official/api/judge0-ce). Set `JUDGE0_BASE_URL=https://judge0-ce.p.rapidapi.com` and set `JUDGE0_API_KEY` to the application's RapidAPI key. The server derives the RapidAPI host from the URL. For a private HTTPS Judge0 CE instance using X-Auth-Token, supply its base URL and token instead. Use a trusted URL because the server sends credentials there.
5. Run `npm --prefix Server start` and `npm --prefix Client start` in separate terminals. Open http://localhost:3000. For a different development server address, set `REACT_APP_BACKEND_URL` in Client/.env. Production always uses the current origin.
6. Register or log in, create and join a room, choose a language, enter code and optional standard input, then click Run. For Java use `public class Main`.

For disposable examples only, development and test mode allow the exact public URL `https://ce.judge0.com` without a key. It can be slow or unavailable. Source and input are sent to the configured service. Keep credentials and sensitive data out of submissions. Never put server secrets in React variables or commit .env files.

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

The offline server tests use database and Judge0 test doubles with real HTTP and Socket.IO connections. The optional live suite sends 14 generated programs through Express and consumes provider quota. From Server with the provider configured in .env, run `LIVE_JUDGE0=1 node --test test/live.test.js` in Bash or `$env:LIVE_JUDGE0='1'; node --test test/live.test.js; Remove-Item Env:LIVE_JUDGE0` in PowerShell.

## Deploy as one Render Web Service

For the [Blueprint](https://render.com/docs/blueprint-spec) option, select **New → Blueprint** and connect the repository. Review [render.yaml](render.yaml), enter the Atlas URI and RapidAPI key when prompted, then apply. The Blueprint selects a free web service, generates a production JWT secret and uses Render's assigned URL for the client origin. Complete steps 5 and 6 below. Set CLIENT_URL explicitly if using a custom domain.

For manual setup, follow these steps.

1. Push this directory to a private Git repository with both folders and both lockfiles. Check that .env, node_modules, Server/temp and Client/build are excluded.
2. In [Render Web Services](https://render.com/docs/web-services), choose **New → Web Service**, connect the repository, select Node and leave Root Directory empty. Use a single instance for the in-memory Socket.IO rooms.
3. Set Build Command to `npm --prefix Server ci && npm --prefix Client ci --include=dev && npm --prefix Client run build`. Set Start Command to `npm --prefix Server start`. Use `/` as the health check path.
4. Add environment variables in the Render dashboard. Use `NODE_VERSION=24.14.1`, `NODE_ENV=production`, `JWT_EXPIRES_IN=1d`, production `MONGO_URI`, a new `JWT_SECRET`, `JUDGE0_BASE_URL` and `JUDGE0_API_KEY`. Set `CLIENT_URL` to the exact public HTTPS origin without a trailing slash. Confirm it once Render assigns the URL. Let Render supply PORT. No frontend environment variables are required.
5. Allow the service's [outbound IP ranges](https://render.com/docs/outbound-ip-addresses) in Atlas Network Access. Redeploy after configuration changes. The server connects to MongoDB before listening.
6. Open the HTTPS URL, sign in from two browser sessions, join one room, verify edits in both directions, reload the editor URL and run a program with input. Confirm logout blocks protected requests. Verify provider usage and quota before inviting users.
