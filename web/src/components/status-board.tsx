import { features, type Status } from '@/data/features';

const order: Status[] = ['tested', 'built', 'planned'];
const legend: Record<Status, string> = { tested: 'Works, seen running', built: 'Built, not yet tested on hardware', planned: 'Planned' };

/** Every feature as a light: on, waiting for its test, or not built. */
export function StatusBoard() {
  return (
    <div className="board">
      <ul className="board__lights">
        {order.flatMap((status) => features.filter((feature) => feature.status === status)).map((feature) => (
          <li key={feature.name} data-status={feature.status}>
            {feature.short}
            <span className="sr-only">: {legend[feature.status]}</span>
          </li>
        ))}
      </ul>
      <p className="board__legend" aria-hidden="true">
        {order.map((status) => <span className="chip" key={status} data-status={status}>{legend[status]}</span>)}
      </p>
    </div>
  );
}
