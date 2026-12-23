import {monitor} from './merchant.mjs'
import { createApp } from './app.mjs';
export { PaymentGuard } from './guard.mjs';
let app, cachedEnv;
export default { async scheduled(event,env){try{await monitor(env,true)}catch{console.warn("merchant:monitor_failed");throw Error("Monitor failed")}},fetch(request, env, ctx) { if (!app || cachedEnv !== env) { app = createApp(env); cachedEnv = env; } return app.fetch(request, env, ctx); } };
