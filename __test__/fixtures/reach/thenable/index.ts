export const load = () => import("node:fs").then((fs) => fs);
export const guard = () => import("node:os").catch(() => undefined);
