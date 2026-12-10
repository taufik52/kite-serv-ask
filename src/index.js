// Boot: kite-serv-ask.
// Required env: SERV_API_KEY (get one at console.openserv.ai).
// See .env.example for the full list. Never commit a real .env.
import { loadConfig } from "./config.js";
import { createApp } from "./server.js";

const config = loadConfig();
const app = createApp(config);

app.listen(config.port, () => {
  console.log(
    `kite-serv-ask listening on :${config.port} ` +
      `| network=${config.network.caip2} ` +
      `| price=${config.priceUsd} USD ` +
      `| serv=${config.servGraphId ? `graph ${config.servGraphId}` : "chat"} ` +
      `| payTo=${config.payTo}`,
  );
});
