import { useState } from "react";
import { GraduationCap } from "lucide-react";

export function CompanyLogo({
  orgName,
  logoUrl,
  brandColor = "#18181b",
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
      ? "h-7 w-7 rounded-md text-[10px]"
      : size === "lg"
        ? "h-12 w-12 rounded-xl text-sm"
        : "h-9 w-9 rounded-lg text-xs";

  if (kind === "PROJECT") {
    return (
      <div
        className={`flex shrink-0 items-center justify-center border border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 ${dims}`}
        title={orgName}
      >
        <GraduationCap className={size === "sm" ? "h-3.5 w-3.5" : size === "lg" ? "h-5 w-5" : "h-4 w-4"} />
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
        className={`flex shrink-0 items-center justify-center border border-zinc-200 font-semibold text-white dark:border-zinc-700 ${dims}`}
        style={{ backgroundColor: brandColor || "#18181b" }}
        title={orgName}
      >
        {initials || orgName.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden border border-zinc-200 bg-white p-1 dark:border-zinc-700 ${dims}`}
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
