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
4. Configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` for Web Push (see below). Keep the private key only in the backend environment.
5. Stop the site, then start it again.

The server binds to the panel-provided `PORT` immediately so IIS can serve the frontend while MongoDB connects. Database-backed API requests return `503` until MongoDB is ready; the server retries failed initial connections and logs the outcome. Keep the hosting-generated `web.config` and confirm it passes `%HTTP_PLATFORM_PORT%` as `PORT`.

## Public Web Push notifications

Generate a VAPID key pair in a trusted environment with `npx web-push generate-vapid-keys`. Set the output as backend-only environment variables:

- `VAPID_PUBLIC_KEY`: public application server key; also returned to the public site by the API
- `VAPID_PRIVATE_KEY`: private application server key; never put this in frontend variables or source control
- `VAPID_SUBJECT`: contact URI such as `mailto:info@waytoloans.com`

Rebuild and deploy the frontend build together with the backend. The root-scoped `/service-worker.js` and `/manifest.webmanifest` files must be served from the same HTTPS origin as the public site. HTTPS is required in production. On iPhone/iPad, users must first use Safari's **Share → Add to Home Screen**, then open the installed site to opt in. Configure CORS/client origin values as usual when frontend and API are hosted on separate origins; the service worker itself must remain on the public site's origin.

The Boss Panel's **Public User Notifications** page is available only to the existing Boss role. It reports accepted push delivery results, not whether an operating system displayed or a user saw the notification.
