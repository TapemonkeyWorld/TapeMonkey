// The same catalog is also read in Node, where Vite's environment is absent.
export const gameBase = import.meta.env?.BASE_URL || '/'
export const gameUrl = (path: string) => gameBase + path.replace(/^\/+/, '')
