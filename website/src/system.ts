export function detectSystem({
  userAgent,
  maxTouchPoints,
}: Pick<Navigator, "userAgent" | "maxTouchPoints">) {
  if (
    /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) ||
    (/Mac/.test(userAgent) && maxTouchPoints > 1)
  )
    return "mobile";
  if (/Windows NT/.test(userAgent)) return "windows";
  if (/Macintosh|Mac OS X/.test(userAgent)) return "mac";
  if (/Linux/.test(userAgent)) return "linux";
  return undefined;
}
