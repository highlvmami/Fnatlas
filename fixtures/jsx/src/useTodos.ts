import { useEffect, useState } from 'react';
import type { Todo } from './types';
import { load } from './api';

export function useTodos() {
  const [todos, setTodos] = useState<Todo[]>([]);
  useEffect(() => {
    load().then(setTodos);
  }, []);
  const finish = (id: number) => setTodos(without(todos, id));
  return { todos, finish };
}
const without = (list: Todo[], id: number) => list.filter((t) => t.id !== id);
