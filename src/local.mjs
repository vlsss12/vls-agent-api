import { serve } from '@hono/node-server';
import { createApp } from './app.mjs';
// Local server deliberately cannot accept live payments without a durable guard.
serve({ fetch: createApp(process.env).fetch, hostname: '127.0.0.1', port: 8420 }, () => console.log('VLS Agent Quality API docs: http://127.0.0.1:8420 (live payments disabled without a durable guard)'));
