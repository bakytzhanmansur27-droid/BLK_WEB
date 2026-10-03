const avatarGradients = [
  "from-[#f7e1e7] to-[#b98796]",
  "from-[#d9c6f5] to-[#8a74b3]",
  "from-[#c6e3f5] to-[#6f95b3]",
  "from-[#f5e3c6] to-[#b3936f]",
  "from-[#c6f5dc] to-[#6fb391]",
];

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function avatarGradient(seed: string) {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return avatarGradients[hash % avatarGradients.length];
}

/** Круглый аватар с инициалами; цвет стабилен для одного seed. */
export function Avatar({ seed, name }: { seed: string; name: string }) {
  return (
    <div
      className={`flex size-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br text-xs font-semibold text-[#1a1014] ${avatarGradient(seed)}`}
    >
      {initials(name)}
    </div>
  );
}
