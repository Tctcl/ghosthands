import type { ReactNode } from "react";
import mark from "./assets/mark.svg";

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <img src={mark} alt="" />
      <h2 className="heading">{title}</h2>
      {children}
    </div>
  );
}
