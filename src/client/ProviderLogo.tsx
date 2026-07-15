import { useState, type CSSProperties } from "react";
import { Boxes } from "lucide-react";

export function ProviderLogo({
  logo,
  name,
  brandColor = "#6b7679",
  size = "medium",
}: {
  logo?: string | null;
  name: string;
  brandColor?: string;
  size?: "small" | "medium" | "large";
}) {
  const [failed, setFailed] = useState(false);
  const style = { "--provider-color": brandColor } as CSSProperties;
  return (
    <span className={`provider-logo provider-logo--${size}`} style={style} aria-hidden="true">
      {logo && !failed ? <img src={logo} alt="" onError={() => setFailed(true)} /> : <Boxes />}
      <span className="sr-only">{name}</span>
    </span>
  );
}
