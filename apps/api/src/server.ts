import "dotenv/config";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";

const env = parseEnv(process.env);
const app = await createApp(env);

try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
