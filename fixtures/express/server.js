import express from 'express';
import posts from './routes/posts.js';
import { requireAuth, errors } from './middleware.js';

const app = express();
app.use(express.json());
app.use('/api/posts', requireAuth, posts);
app.get('/health', (req, res) => res.json({ ok: true }));
app.use(errors);
app.listen(3000);
