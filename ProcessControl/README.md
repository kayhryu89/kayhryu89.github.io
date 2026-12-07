# Process Control Laboratory

Public Quarto resource at /ProcessControl/. Student UI and a public example are self-contained; no actual roster, original parameter DB, practice parameter DB, keys or audit records belong in this public repository. The public example is not a graded experiment.

## Deploy the private Node.js server (Node 20+)

1. Copy the six runtime files from this directory to a private host: server.mjs, engine.mjs, index.html, app.js, lab.css, config.js. Put the instructor-supplied private-db.json outside the public document root. The API only serves five explicitly permitted static assets.
2. Set PC_DB to the private JSON file path, PC_SIGNING_KEY to a secret of at least 32 characters, PC_ADMIN_KEY to a separate secret (optional instructor API test), PC_LOG to a private writable audit file path. Run `node server.mjs` (default binds 127.0.0.1:8080). For same-host local testing set PC_LOCAL_ORIGIN=http://localhost:8080 and open that URL. Use HTTPS reverse proxy / firewall for production. Set HOST and PORT as needed. No npm dependencies.
3. Set PC_ORIGIN to the public page origin (default https://kayhryu89.github.io). Once the HTTPS API is deployed, put its origin (not credentials) in config.js and commit. GitHub Pages cannot run Node.js or maintain server logs.
4. Use the public demo without entering a real student ID. Real experiments require the private API. The instructor ID is a model lookup, not proof of identity; add institutional authentication or distribute per-student access tokens before treating results as attributable.

## Agent routing and evaluation

The server supports separate private first-order-plus-dead-time practice models. It routes to them only for a configured verified edge assertion or direct provider network + declared agent UA. Configure PC_AGENT_CIDRS as a JSON map of provider names to current verified request IP CIDRs; check the provider documentation and update periodically. Behind a reverse proxy use a trusted edge that verifies provider identity, strips all incoming x-pc-agent/x-pc-edge-key headers, and sets them itself using PC_EDGE_KEY. Do not trust user-supplied forwarding headers. Without either configuration, no agent is positively verified. Optional PC_ROUTE_DECLARED=1 routes self-declared UA matches to practice; this is deliberately disabled by default because it is spoofable. Instructor API test: POST /api/load with instructor studentId, adminKey and practice:true. No secret belongs in GitHub or browser code.

Practice sessions use the same interface but are labelled practice and excluded from graded submissions. Detection is incomplete and not evidence of individual misconduct. Unknown or accessibility/automation clients receive original unless verified. Explain rules and data retention to students; instructor review is required. Agent providers that operate a normal browser may not be detectable.

## Data

CSV row at time t>0 describes the MV applied during [t-1,t) and the measured PV at t. Settings and events are recorded with application time. Noise and initial conditions are repeatable after Reset. Server calculates all samples at 1 s increments paced by monotonic elapsed time; speed changes wall-clock pacing only. Run history lives in the current session; the instructor audit is private JSONL. CSV export includes a server HMAC over student ID + newline + unsigned CSV (without UTF-8 BOM); the last line is # HMAC-SHA256,<hex>. Verify server-side using the secret, not in the browser: `node verify.mjs STUDENT_ID file.csv` with PC_SIGNING_KEY set. The final signature line is metadata; omit it when importing numerical data. Demo CSV has no server signature. Do not grade solely from a signature or an agent signal.

Limitations: no institutional authentication, no central web dashboard, no live deployment provisioned here; run data held in memory until session expiry/restart, audit persists. Before use, set a retention policy, add production rate limiting and HTTPS, verify all assigned models, and run browser/API smoke tests on the actual host. No grade automation.
