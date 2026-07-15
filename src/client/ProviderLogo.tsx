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
  const [loading, setLoading] = useState(true);
  const style = { "--provider-color": brandColor } as CSSProperties;
  return (
    <span className={`provider-logo provider-logo--${size} ${loading ? "provider-logo--loading" : ""}`} style={style} aria-hidden="true">
      {logo && !failed ? (
        <img src={logo} alt="" onLoad={() => setLoading(false)} onError={() => setFailed(true)} />
      ) : (
        <Boxes />
      )}
      <span className="sr-only">{name}</span>
    </span>
  );
}
