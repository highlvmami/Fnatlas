import { Router } from 'express';
import * as posts from '../models/posts.js';

const router = Router();
router.get('/', (req, res) => res.json(posts.listPosts()));
router.post('/', (req, res) => res.json({ id: posts.createPost(req.user.id, req.body.text, []) }));
router
  .route('/:id')
  .get((req, res) => res.json({ id: req.params.id }))
  .delete((req, res) => {
    posts.deletePost(req.params.id);
    res.end();
  });
router.post('/:id/pin', (req, res) => res.end());
router.delete('/:id/pin', (req, res) => res.end());
export default router;
