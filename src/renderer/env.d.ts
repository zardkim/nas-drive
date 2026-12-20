declare module '*.css'
/** Vite가 빌드할 때 채운다 */
interface ImportMeta { glob<T>(pattern: string, options: { eager: true; query: string; import: string }): Record<string, T | undefined> }
interface Window { nas: import('../shared/api.ts').Bridge }
