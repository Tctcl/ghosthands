import { Icon } from "../Icons";
import type { Surface } from "./contract";
import { useSurfaceServices } from "./services";

/** The plain panel shown for a kind of screen that has no surface yet. */
export const missingSurface: Surface = {
  kinds: [],
  size: () => ({ w: 2, h: 2 }),
  saved: false,
  usePanel: (props) => {
    const services = useSurfaceServices();
    return {
      title: props.screen.title,
      ...(props.screen.subtitle === "" ? {} : { subtitle: props.screen.subtitle }),
      icon: <Icon name="info" size="sm" />,
      className: `kind-${props.screen.kind}`,
      status: { kind: "gone", label: "Not available" },
      control: { by: "nobody", agentsAllowed: false },
      body: (
        <div className="panel-message">
          <strong>This panel can't be shown</strong>
        </div>
      ),
      closing: "Close panel",
      onClose: services.onClose,
    };
  },
};
