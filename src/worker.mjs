import { createApp } from './app.mjs';
export { PaymentGuard } from './guard.mjs';
let app, cachedEnv;
export default { fetch(request, env, ctx) { if (!app || cachedEnv !== env) { app = createApp(env); cachedEnv = env; } return app.fetch(request, env, ctx); } };
