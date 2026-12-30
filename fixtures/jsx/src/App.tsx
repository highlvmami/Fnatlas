import { useState } from 'react';
import { Button, Card as Box } from './ui';
import { useTodos } from './useTodos';
import type { Todo } from './types';

function Row({ todo, onDone }: { todo: Todo; onDone: (id: number) => void }) {
  const done = () => onDone(todo.id);
  return (
    <li>
      {todo.text} <Button onClick={done}>Bitti</Button>
    </li>
  );
}
export default function App() {
  const { todos, finish } = useTodos();
  const [open, setOpen] = useState(true);
  return (
    <Box title="İşler">
      {open && todos.map((t) => <Row key={t.id} todo={t} onDone={finish} />)}
      <Button onClick={() => setOpen(!open)}>Aç</Button>
    </Box>
  );
}
