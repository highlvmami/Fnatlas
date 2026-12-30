import type { ReactNode } from 'react';

export const Button = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button className={cls('btn')} onClick={onClick}>
    {children}
  </button>
);
export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={cls('card')}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
function cls(name: string) {
  return `ui-${name}`;
}
