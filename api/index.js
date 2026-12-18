import { createApp } from "../server/app.js";
let appPromise;
export default async function handler(req, res) {
  try {
    appPromise ??= createApp().catch((error) => { appPromise = undefined; throw error; });
    const app = await appPromise;
    return app(req, res);
  } catch {
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "Dashboard configuration or database connection is unavailable." }));
  }
}
