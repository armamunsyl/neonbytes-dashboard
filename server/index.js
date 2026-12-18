import { createApp } from "./app.js";
import { disconnectDB } from "./db.js";
const app = await createApp();
const production = process.env.NODE_ENV === "production";
const server = app.listen(
  Number(process.env.PORT) || 3001,
  process.env.HOST || (production ? "0.0.0.0" : "127.0.0.1"),
  () => console.log("NeonBytes API ready on port " + (process.env.PORT || 3001)),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    app.locals.closeStreams();
    server.close();
    await disconnectDB();
    process.exit(0);
  });
