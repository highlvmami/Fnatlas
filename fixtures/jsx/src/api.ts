import type { Todo } from './types';
const URL_TODOS = '/api/todos';
export async function load(): Promise<Todo[]> {
  return (await fetch(URL_TODOS)).json();
}
