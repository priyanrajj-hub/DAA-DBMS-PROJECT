import { useState } from "react";
import { FlaskConical } from "lucide-react";

export function CompanyLogo({
  orgName,
  logoUrl,
  brandColor = "#6366f1",
  kind = "PLACEMENT",
  size = "md",
}: {
  orgName: string;
  logoUrl?: string | null;
  brandColor?: string | null;
  kind?: string;
  size?: "sm" | "md" | "lg";
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const dims =
    size === "sm"
      ? "h-7 w-7 rounded-lg text-[10px]"
      : size === "lg"
        ? "h-12 w-12 rounded-2xl text-sm"
        : "h-9 w-9 rounded-xl text-xs";

  const color = brandColor || "#6366f1";

  if (kind === "PROJECT") {
    return (
      <div
        className={`flex shrink-0 items-center justify-center border border-white/15 text-white shadow-sm ${dims}`}
        style={{ background: `linear-gradient(135deg, ${color}, #0f172a)` }}
        title={orgName}
      >
        <FlaskConical className={size === "sm" ? "h-3.5 w-3.5" : size === "lg" ? "h-5 w-5" : "h-4 w-4"} />
      </div>
    );
  }

  const initials = orgName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  if (!logoUrl || imgFailed) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center border border-white/15 font-bold text-white shadow-sm ${dims}`}
        style={{ background: `linear-gradient(135deg, ${color}, #1e293b)` }}
        title={orgName}
      >
        {initials || orgName.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-700/80 ${dims}`}
      title={orgName}
    >
      <img
        src={logoUrl}
        alt={`${orgName} logo`}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="h-full w-full object-contain"
      />
    </div>
  );
}
