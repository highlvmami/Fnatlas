import { Router } from 'express';
import * as posts from '../models/posts.js';

const router = Router();
router.get('/', (req, res) => {
  res.json(posts.listPosts());
});
router.post('/', validate, async (req, res) => {
  const post = posts.createPost(req.user, req.body.text);
  res.status(201).json(post);
});
router
  .route('/:id')
  .get((req, res) => res.json(posts.getPost(req.params.id)));

function validate(req, res, next) {
  req.body?.text ? next() : res.status(400).end();
}
export default router;
