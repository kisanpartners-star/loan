# Deployment checklist (SmarterASP.NET / IIS)

## Upload with FileZilla

From the backend folder, upload:

- `src\`
- `package.json`
- `package-lock.json`
- `uploads\` (preserve any files the app needs)
- `dist\` if serving the frontend build from this app; build it from the sibling `frontend\` folder first
- `.env` only if the hosting panel does not provide the required environment variables; never commit or share it

Do not upload `node_modules` through FileZilla's normal file-by-file transfer, and **do not upload `web.config`**. The hosting panel generates `web.config`.

In FileZilla, set maximum simultaneous connections to **2-3**. After uploading, check the **Failed transfers** tab and retry any failures.

Alternatively, create a zip archive of `node_modules`, upload that single file, then extract it on the server. Ensure dependencies are installed for the server's Windows/Node environment.

## Hosting panel

1. Open **Manage Website** and enable **Node.js**.
2. In **Node.js App**, set the startup file to `src\server.js` (with the backend folder as the application root).
3. Configure `PORT` as supplied by the panel, `NODE_ENV=production`, `MONGODB_URI` or `MONGO_URI`, and the required JWT secrets.
4. Stop the site, then start it again.

The server binds to the panel-provided `PORT` immediately so IIS can serve the frontend while MongoDB connects. Database-backed API requests return `503` until MongoDB is ready; the server retries failed initial connections and logs the outcome. Keep the hosting-generated `web.config` and confirm it passes `%HTTP_PLATFORM_PORT%` as `PORT`.
