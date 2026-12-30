import express from 'express';
import { removeUser, setRole } from '../models/users.js';

const router = express.Router();
router.patch('/users/:id/role', rolDegistir);
router.delete('/users/:id', (req, res) => {
  removeUser(req.params.id);
  res.end();
});

function rolDegistir(req, res) {
  setRole(req.params.id, req.body.role);
  res.end();
}
export default router;
