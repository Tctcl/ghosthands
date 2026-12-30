import { ConnectWizard } from "./ConnectWizard";
import type { ConnectTabProps } from "./tabs";

/** The phone wizard inside the Connect dialog. Its cable and Wi-Fi tabs are the second level. */
export function PhoneTab({ onOpenAdbSettings, onOpenRescue }: ConnectTabProps) {
  return (
    <ConnectWizard
      embedded
      onClose={() => undefined}
      {...(onOpenAdbSettings === undefined ? {} : { onOpenAdbSettings })}
      {...(onOpenRescue === undefined ? {} : { onOpenRescue })}
    />
  );
}
