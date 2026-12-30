import express from 'express';
import posts from './routes/posts.js';
import admin from './routes/admin.js';
import { girisGerekli, sayac } from './koruma.js';
import { listTags } from './models/posts.js';

const { PORT = 3000, DATA_DIR } = process.env;
const app = express();
app.use(express.json());
app.use(sayac);
app.use('/api/posts', girisGerekli, posts);
app.use('/api/admin', admin);
app.get('/api/tags', (req, res) => res.json(listTags(req.query.sort)));
app.post('/iletisim', (req, res) => {
  kaydet(req.body);
  res.redirect('/');
});
app.all('/api/durum', (req, res) => res.json({ dir: DATA_DIR }));
app.use('/api', (req, res) => res.status(404).end());
app.listen(PORT);

function kaydet(body) {
  console.log(body);
}
