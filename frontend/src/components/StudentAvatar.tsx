import { useState } from "react";

const FEMALE_FIRST_NAMES = new Set([
  "ananya",
  "diya",
  "meera",
  "priya",
  "sneha",
  "kavya",
  "nisha",
  "pooja",
  "divya",
  "lakshmi",
  "harini",
  "tara",
  "riya",
  "aishwarya",
]);

function pickAvatarUrl(name: string, studentId: number): string {
  const first = name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const isFemale = FEMALE_FIRST_NAMES.has(first);
  const idx = Math.abs(studentId) % 2;
  if (isFemale) {
    return idx === 0 ? "/images/avatars/f1.jpg" : "/images/avatars/f2.jpg";
  }
  return idx === 0 ? "/images/avatars/m1.jpg" : "/images/avatars/m2.jpg";
}

export function StudentAvatar({
  name,
  studentId,
  size = "sm",
}: {
  name: string;
  studentId: number;
  size?: "xs" | "sm" | "md" | "lg";
}) {
  const [failed, setFailed] = useState(false);

  const sizeCls =
    size === "xs"
      ? "h-6 w-6 text-[10px]"
      : size === "sm"
        ? "h-7 w-7 text-[11px]"
        : size === "lg"
          ? "h-12 w-12 text-sm"
          : "h-9 w-9 text-xs";

  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  if (failed) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-zinc-100 font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 ${sizeCls}`}
      >
        {initials}
      </div>
    );
  }

  return (
    <img
      src={pickAvatarUrl(name, studentId)}
      alt={name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`shrink-0 rounded-full border border-zinc-200 object-cover dark:border-zinc-700 ${sizeCls}`}
    />
  );
}
